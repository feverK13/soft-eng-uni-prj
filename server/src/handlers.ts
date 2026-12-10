import type pg from 'pg'
import { AppError } from './errors.ts'
import { fmtDate, fmtTime } from './dates.ts'
import { buildSnapshot } from './snapshot.ts'
import { auditNext, withTx, type Db } from './tx.ts'
import { closeStaleShifts } from './shifts.ts'
import type { MessageType, Payload } from './schemas.ts'

// Обробники команд: по одному на кожен метод ApiClient. Права перевіряються за даними БД (D17, D27).

export type Ctx = { pool: pg.Pool }
type Handler<T extends MessageType> = (ctx: Ctx, p: Payload<T>) => Promise<unknown>
type Registry = { [T in MessageType]: { mutates: boolean; run: Handler<T> } }

type Emp = { id: number; full_name: string; role: 'employee' | 'manager' | 'admin'; department_id: number }

async function getEmployee(c: Db, id: number): Promise<Emp> {
  const r = await c.query<Emp>('SELECT id, full_name, role, department_id FROM employees WHERE id = $1', [id])
  const e = r.rows[0]
  if (!e) throw new AppError('NOT_FOUND', 'Працівника не знайдено')
  return e
}

async function requireRole(c: Db, userId: number, role: Emp['role']): Promise<Emp> {
  const u = await getEmployee(c, userId)
  if (u.role !== role) {
    throw new AppError('FORBIDDEN', role === 'admin' ? 'Дія доступна лише адміністратору' : 'Дія доступна лише керівнику')
  }
  return u
}

// ── зміна працівника ─────────────────────────────────────────────────────────

async function openEntry(c: Db, employeeId: number) {
  const r = await c.query<{ id: number }>('SELECT id FROM time_entries WHERE employee_id = $1 AND check_out IS NULL FOR UPDATE', [employeeId])
  return r.rows[0]
}

const checkIn: Handler<'time.checkIn'> = async ({ pool }, { userId }) => {
  await closeStaleShifts(pool)
  await withTx(pool, userId, async (c) => {
    const emp = await getEmployee(c, userId)
    if (emp.role === 'admin') throw new AppError('FORBIDDEN', 'Адміністратор не обліковує свій час')
    if (await openEntry(c, userId)) throw new AppError('CONFLICT', 'зміна вже відкрита')
    const done = await c.query(
      `SELECT 1 FROM time_entries WHERE employee_id = $1
          AND (check_in AT TIME ZONE fn_tz())::date = (now() AT TIME ZONE fn_tz())::date`,
      [userId],
    )
    if (done.rowCount) throw new AppError('CONFLICT', 'зміну за сьогодні вже завершено')
    const leave = await c.query(
      `SELECT 1 FROM leave_requests WHERE employee_id = $1 AND status = 'approved'
          AND (now() AT TIME ZONE fn_tz())::date BETWEEN date_from AND date_to`,
      [userId],
    )
    if (leave.rowCount) throw new AppError('CONFLICT', 'Сьогодні у вас затверджена відсутність')
    // Час бере сервер (ЛР1, 6.2): годинник клієнта не використовується. is_late рахує trg_check_late.
    await c.query('INSERT INTO time_entries (employee_id, check_in) VALUES ($1, now())', [userId])
  })
  return null
}

const toggleBreak: Handler<'time.toggleBreak'> = async ({ pool }, { userId }) => {
  await closeStaleShifts(pool)
  await withTx(pool, userId, async (c) => {
    await getEmployee(c, userId)
    const entry = await openEntry(c, userId)
    if (!entry) throw new AppError('CONFLICT', 'Немає відкритої зміни')
    const open = await c.query('UPDATE breaks SET ended_at = now() WHERE time_entry_id = $1 AND ended_at IS NULL', [entry.id])
    if (!open.rowCount) await c.query('INSERT INTO breaks (time_entry_id, started_at) VALUES ($1, now())', [entry.id])
  })
  return null
}

const checkOut: Handler<'time.checkOut'> = async ({ pool }, { userId }) => {
  await closeStaleShifts(pool)
  await withTx(pool, userId, async (c) => {
    await getEmployee(c, userId)
    const entry = await openEntry(c, userId)
    if (!entry) throw new AppError('CONFLICT', 'Немає відкритої зміни')
    await c.query('UPDATE breaks SET ended_at = now() WHERE time_entry_id = $1 AND ended_at IS NULL', [entry.id])
    await c.query('UPDATE time_entries SET check_out = now() WHERE id = $1', [entry.id]) // trg_calc_duration
  })
  return null
}

// ── заявки ──────────────────────────────────────────────────────────────────

const submitLeave: Handler<'leave.submit'> = async ({ pool }, { userId, leave }) => {
  if (leave.employeeId !== userId) throw new AppError('FORBIDDEN', 'Заявку можна подати лише від свого імені')
  await withTx(pool, userId, async (c) => {
    await getEmployee(c, userId)
    // Статус завжди «Очікує»; перетин із іншими заявками відхиляє trg_leave_overlap.
    await c.query(
      `INSERT INTO leave_requests (employee_id, type, date_from, date_to, status, comment)
       VALUES ($1, $2, $3, $4, 'pending', $5)`,
      [userId, leave.type, leave.dateFrom, leave.dateTo, leave.comment],
    )
  })
  return null
}

const decideLeave: Handler<'leave.decide'> = async ({ pool }, { userId, id, status, reviewComment }) => {
  await withTx(pool, userId, async (c) => {
    const req = (await c.query<{ id: number; employee_id: number; status: string }>(
      'SELECT id, employee_id, status FROM leave_requests WHERE id = $1 FOR UPDATE', [id])).rows[0]
    if (!req) throw new AppError('NOT_FOUND', 'Заявку не знайдено')
    if (req.status !== 'pending') throw new AppError('CONFLICT', 'заявку вже розглянуто')
    const reviewer = await getEmployee(c, userId)
    const owner = await getEmployee(c, req.employee_id)
    if (reviewer.role !== 'manager') throw new AppError('FORBIDDEN', 'Рішення може ухвалити лише керівник')
    if (reviewer.id === owner.id) throw new AppError('FORBIDDEN', 'Не можна розглядати власну заявку')
    if (owner.role === 'employee' && owner.department_id !== reviewer.department_id) {
      throw new AppError('FORBIDDEN', 'Це заявка працівника іншого відділу')
    }
    if (status === 'rejected' && !reviewComment) throw new AppError('VALIDATION', 'Вкажіть причину відхилення', 'reviewComment')
    await c.query('UPDATE leave_requests SET status = $2, reviewed_by = $3, review_comment = $4 WHERE id = $1', [id, status, userId, reviewComment])
  })
  return null
}

// ── адмін: працівники ───────────────────────────────────────────────────────

const saveEmployee: Handler<'employee.save'> = async ({ pool }, { userId, employee: e }) => {
  await withTx(pool, userId, async (c) => {
    await requireRole(c, userId, 'admin')
    const isNew = e.id === 0
    if (!isNew) await getEmployee(c, e.id)
    if (!isNew && e.id === userId && (e.role !== 'admin' || !e.isActive)) {
      throw new AppError('FORBIDDEN', 'Не можна позбавити себе прав адміністратора')
    }
    if (!isNew && e.role !== 'manager') {
      const heads = await c.query('SELECT 1 FROM departments WHERE manager_id = $1', [e.id])
      if (heads.rowCount) throw new AppError('CONFLICT', 'Спершу призначте іншого керівника відділу')
    }
    const dept = (await c.query<{ name: string }>('SELECT name FROM departments WHERE id = $1', [e.departmentId])).rows[0]
    if (!dept) throw new AppError('VALIDATION', 'Оберіть відділ', 'departmentId')
    const pos = (await c.query<{ title: string }>('SELECT title FROM positions WHERE id = $1', [e.positionId])).rows[0]
    if (!pos) throw new AppError('VALIDATION', 'Оберіть посаду', 'positionId')

    await auditNext(c, 'employees', isNew ? 'Додавання' : 'Редагування', e.fullName, `${dept.name}, ${pos.title}`)
    let id = e.id
    if (isNew) {
      // login/password_hash потрібні схемі ЛР1, але в системі входу немає (D17): службові значення.
      id = (await c.query<{ id: number }>(
        `WITH n AS (SELECT nextval(pg_get_serial_sequence('employees', 'id'))::int AS id)
         INSERT INTO employees (id, full_name, login, password_hash, role, department_id, position_id, hire_date, is_active)
         SELECT n.id, $1, 'user' || n.id, '-', $2::user_role, $3, $4, $5, $6 FROM n RETURNING id`,
        [e.fullName, e.role, e.departmentId, e.positionId, e.hireDate, e.isActive])).rows[0]!.id
    } else {
      await c.query(
        `UPDATE employees SET full_name = $2, role = $3::user_role, department_id = $4, position_id = $5, hire_date = $6, is_active = $7
          WHERE id = $1`,
        [id, e.fullName, e.role, e.departmentId, e.positionId, e.hireDate, e.isActive])
    }
    if (e.role !== 'admin') {
      const has = await c.query('SELECT 1 FROM work_schedules WHERE employee_id = $1', [id])
      if (!has.rowCount) {
        await c.query(
          `INSERT INTO work_schedules (employee_id, weekday, start_time, end_time)
           SELECT $1, d, '09:00', '18:00' FROM generate_series(1, 5) AS d`, [id])
      }
    }
  })
  return null
}

const deleteEmployee: Handler<'employee.delete'> = async ({ pool }, { userId, id }) => {
  await withTx(pool, userId, async (c) => {
    await requireRole(c, userId, 'admin')
    const emp = await getEmployee(c, id)
    if (id === userId) throw new AppError('FORBIDDEN', 'Не можна видалити самого себе')
    const heads = await c.query('SELECT 1 FROM departments WHERE manager_id = $1', [id])
    if (heads.rowCount) throw new AppError('CONFLICT', 'Спершу призначте іншого керівника відділу')
    await auditNext(c, 'employees', 'Видалення', emp.full_name, 'працівника видалено разом з його записами')
    // Зовнішні ключі ЛР1 — RESTRICT, тому залежні рядки прибираємо явно (перерви видаляються каскадом із змінами).
    await c.query('UPDATE leave_requests SET reviewed_by = NULL WHERE reviewed_by = $1', [id])
    await c.query('DELETE FROM time_entries WHERE employee_id = $1', [id])
    await c.query('DELETE FROM leave_requests WHERE employee_id = $1', [id])
    await c.query('DELETE FROM work_schedules WHERE employee_id = $1', [id])
    await c.query('DELETE FROM employees WHERE id = $1', [id])
  })
  return null
}

// ── адмін: відділи, посади ──────────────────────────────────────────────────

const saveDepartment: Handler<'department.save'> = async ({ pool }, { userId, department: d }) => {
  await withTx(pool, userId, async (c) => {
    await requireRole(c, userId, 'admin')
    const isNew = d.id === 0
    if (!isNew && !(await c.query('SELECT 1 FROM departments WHERE id = $1', [d.id])).rowCount) {
      throw new AppError('NOT_FOUND', 'Відділ не знайдено')
    }
    const dup = await c.query('SELECT 1 FROM departments WHERE id <> $1 AND lower(name) = lower($2)', [d.id, d.name])
    if (dup.rowCount) throw new AppError('VALIDATION', 'Відділ з такою назвою вже існує', 'name')
    let managerName = 'не призначено'
    if (d.managerId !== null) {
      const m = (await c.query<{ full_name: string; role: string }>('SELECT full_name, role FROM employees WHERE id = $1', [d.managerId])).rows[0]
      if (m?.role !== 'manager') throw new AppError('VALIDATION', 'Керівником може бути лише працівник з роллю «Керівник»', 'managerId')
      managerName = m.full_name
    }
    await auditNext(c, 'departments', isNew ? 'Додавання' : 'Редагування', d.name, `керівник: ${managerName}`)
    if (isNew) await c.query('INSERT INTO departments (name, manager_id) VALUES ($1, $2)', [d.name, d.managerId])
    else await c.query('UPDATE departments SET name = $2, manager_id = $3 WHERE id = $1', [d.id, d.name, d.managerId])
  })
  return null
}

const deleteDepartment: Handler<'department.delete'> = async ({ pool }, { userId, id }) => {
  await withTx(pool, userId, async (c) => {
    await requireRole(c, userId, 'admin')
    const dept = (await c.query<{ name: string }>('SELECT name FROM departments WHERE id = $1', [id])).rows[0]
    if (!dept) throw new AppError('NOT_FOUND', 'Відділ не знайдено')
    if ((await c.query('SELECT 1 FROM employees WHERE department_id = $1', [id])).rowCount) {
      throw new AppError('CONFLICT', 'У відділі є працівники — спершу перенесіть їх')
    }
    await auditNext(c, 'departments', 'Видалення', dept.name, 'відділ видалено')
    await c.query('DELETE FROM departments WHERE id = $1', [id])
  })
  return null
}

const savePosition: Handler<'position.save'> = async ({ pool }, { userId, id, title }) => {
  await withTx(pool, userId, async (c) => {
    await requireRole(c, userId, 'admin')
    const isNew = id === undefined
    if (!isNew && !(await c.query('SELECT 1 FROM positions WHERE id = $1', [id])).rowCount) {
      throw new AppError('NOT_FOUND', 'Посаду не знайдено')
    }
    const dup = await c.query('SELECT 1 FROM positions WHERE id <> $1 AND lower(title) = lower($2)', [id ?? 0, title])
    if (dup.rowCount) throw new AppError('VALIDATION', 'Така посада вже існує', 'title')
    await auditNext(c, 'positions', isNew ? 'Додавання' : 'Редагування', `Посада: ${title}`, isNew ? 'нова посада' : 'назву змінено')
    if (isNew) await c.query('INSERT INTO positions (title) VALUES ($1)', [title])
    else await c.query('UPDATE positions SET title = $2 WHERE id = $1', [id, title])
  })
  return null
}

const deletePosition: Handler<'position.delete'> = async ({ pool }, { userId, id }) => {
  await withTx(pool, userId, async (c) => {
    await requireRole(c, userId, 'admin')
    const pos = (await c.query<{ title: string }>('SELECT title FROM positions WHERE id = $1', [id])).rows[0]
    if (!pos) throw new AppError('NOT_FOUND', 'Посаду не знайдено')
    if ((await c.query('SELECT 1 FROM employees WHERE position_id = $1', [id])).rowCount) {
      throw new AppError('CONFLICT', 'Посаду обіймають працівники — спершу змініть їм посаду')
    }
    await auditNext(c, 'positions', 'Видалення', `Посада: ${pos.title}`, 'посаду видалено')
    await c.query('DELETE FROM positions WHERE id = $1', [id])
  })
  return null
}

// ── адмін: графік, корекція ─────────────────────────────────────────────────

const saveSchedule: Handler<'schedule.save'> = async ({ pool }, { userId, employeeId, start, end, days }) => {
  await withTx(pool, userId, async (c) => {
    await requireRole(c, userId, 'admin')
    const emp = await getEmployee(c, employeeId)
    if (end <= start) throw new AppError('VALIDATION', 'Кінець має бути пізніше за початок', 'end')
    await auditNext(c, 'work_schedules', 'Редагування', emp.full_name, `${start}–${end}`)
    await c.query('DELETE FROM work_schedules WHERE employee_id = $1', [employeeId])
    await c.query(
      `INSERT INTO work_schedules (employee_id, weekday, start_time, end_time)
       SELECT $1, d, $3::time, $4::time FROM unnest($2::int[]) AS d`,
      [employeeId, [...new Set(days)].sort(), start, end])
  })
  return null
}

const correctEntry: Handler<'entry.correct'> = async ({ pool }, { userId, entry, reason }) => {
  await withTx(pool, userId, async (c) => {
    await requireRole(c, userId, 'admin')
    const stored = (await c.query<{ id: number; employee_id: number; check_in: Date; check_out: Date | null }>(
      'SELECT id, employee_id, check_in, check_out FROM time_entries WHERE id = $1 FOR UPDATE', [entry.id])).rows[0]
    if (!stored) throw new AppError('NOT_FOUND', 'Запису не знайдено')
    const emp = await getEmployee(c, stored.employee_id)
    if (!entry.checkOut) throw new AppError('VALIDATION', 'Вкажіть час виходу', 'checkOut')
    const checkIn = new Date(entry.checkIn)
    const checkOut = new Date(entry.checkOut)
    if (checkOut <= checkIn) throw new AppError('VALIDATION', 'Вихід має бути пізніше за прихід', 'checkOut')

    const change = [
      stored.check_in.getTime() !== checkIn.getTime() && `прихід ${fmtTime(stored.check_in)} → ${fmtTime(checkIn)}`,
      stored.check_out && stored.check_out.getTime() !== checkOut.getTime() && `вихід ${fmtTime(stored.check_out)} → ${fmtTime(checkOut)}`,
    ].filter(Boolean).join(', ')
    await auditNext(c, 'time_entries', 'Корекція', `${emp.full_name}, ${fmtDate(checkIn)}`, `${change || 'без змін часу'} (${reason})`)
    // trg_check_late перераховує запізнення, trg_calc_duration — тривалість.
    await c.query('UPDATE time_entries SET check_in = $2, check_out = $3 WHERE id = $1', [entry.id, checkIn, checkOut])
  })
  return null
}

// ── звіт, знімок, демо ──────────────────────────────────────────────────────

const departmentReport: Handler<'report.department'> = async ({ pool }, { userId, departmentId, from, to }) => {
  const c = await pool.connect()
  try {
    const user = await getEmployee(c, userId)
    if (user.role === 'employee') throw new AppError('FORBIDDEN', 'Звіт доступний лише керівнику та адміністратору')
    if (user.role === 'manager' && user.department_id !== departmentId) {
      throw new AppError('FORBIDDEN', 'Керівник може отримати звіт лише по своєму відділу')
    }
    const r = await c.query(
      `SELECT employee_id AS "employeeId", full_name AS name, worked_minutes AS minutes, norm_minutes AS norm,
              late_count AS late, leave_days AS "leaveDays", overtime_minutes AS overtime
         FROM fn_department_report($1, $2, $3)`,
      [departmentId, from, to])
    return { rows: r.rows }
  } finally {
    c.release()
  }
}

const resetDemo: Handler<'demo.reset'> = async ({ pool }) => {
  await withTx(pool, null, (c) => c.query('SELECT fn_seed_demo()'))
  return null
}

export const handlers: Registry = {
  'snapshot.get': { mutates: false, run: ({ pool }) => buildSnapshot(pool) },
  'demo.reset': { mutates: true, run: resetDemo },
  'time.checkIn': { mutates: true, run: checkIn },
  'time.toggleBreak': { mutates: true, run: toggleBreak },
  'time.checkOut': { mutates: true, run: checkOut },
  'leave.submit': { mutates: true, run: submitLeave },
  'leave.decide': { mutates: true, run: decideLeave },
  'employee.save': { mutates: true, run: saveEmployee },
  'employee.delete': { mutates: true, run: deleteEmployee },
  'department.save': { mutates: true, run: saveDepartment },
  'department.delete': { mutates: true, run: deleteDepartment },
  'position.save': { mutates: true, run: savePosition },
  'position.delete': { mutates: true, run: deletePosition },
  'schedule.save': { mutates: true, run: saveSchedule },
  'entry.correct': { mutates: true, run: correctEntry },
  'report.department': { mutates: false, run: departmentReport },
}
