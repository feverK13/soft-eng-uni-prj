import type pg from 'pg'
import { WebSocket } from 'ws'
import { mapDbError, type AppError, type ErrorCode } from './errors.ts'
import { handlers } from './handlers.ts'
import { createPool, safeMessage } from './pool.ts'
import { migrate } from './migrate.ts'
import { startServer } from './server.ts'
import { closeStaleShifts } from './shifts.ts'
import { buildSnapshot } from './snapshot.ts'

// Інтеграційна перевірка на справжній БД (ЛР4, 14 тест-процедур). Демо-дані не псуються:
// тести працюють на власних записах (тестовий відділ і працівники), у кінці вони й рядки журналу видаляються.
// Запуск: npm run test:db  (потрібен server/.env)


type Result = { n: number; name: string; ok: boolean; note: string }
const results: Result[] = []

async function step(n: number, name: string, fn: () => Promise<string | void>) {
  try {
    const note = (await fn()) ?? ''
    results.push({ n, name, ok: true, note })
    console.log(`  ✓ ${String(n).padStart(2)}. ${name}${note ? ` — ${note}` : ''}`)
  } catch (e) {
    const note = e instanceof Error ? e.message : String(e)
    results.push({ n, name, ok: false, note })
    console.log(`  ✗ ${String(n).padStart(2)}. ${name} — ${note}`)
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

/** Очікуємо помилку протоколу з кодом (і, за потреби, полем). */
async function expectCode(p: Promise<unknown>, code: ErrorCode, field?: string): Promise<AppError> {
  try {
    await p
  } catch (e) {
    const err = mapDbError(e)
    assert(err.code === code, `очікували ${code}, отримали ${err.code}: ${err.message}`)
    if (field) assert(err.field === field, `очікували поле ${field}, отримали ${err.field ?? '—'}`)
    return err
  }
  throw new Error(`очікували помилку ${code}, але операція пройшла`)
}

async function main() {
  const pool = createPool(4)
  const ctx = { pool }
  await migrate(pool, () => undefined)
  const rand = Math.random().toString(36).slice(2, 8)
  const q = async <T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, params: unknown[] = []) =>
    (await pool.query<T>(sql, params)).rows
  const one = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) => (await q<T>(sql, params))[0]!

  const auditBefore = (await one<{ m: number }>('SELECT coalesce(max(id), 0)::int AS m FROM audit_log')).m
  const admin = (await one<{ id: number }>("SELECT id FROM employees WHERE role = 'admin' ORDER BY id LIMIT 1")).id
  const otherManager = (await one<{ id: number }>("SELECT id FROM employees WHERE role = 'manager' ORDER BY id LIMIT 1")).id

  // ── тестові записи ──
  const deptId = (await one<{ id: number }>('INSERT INTO departments (name) VALUES ($1) RETURNING id', [`ТЕСТ-${rand}`])).id
  const mk = async (name: string, role: 'employee' | 'manager', dept: number) => {
    const id = (await one<{ id: number }>(
      `INSERT INTO employees (full_name, login, password_hash, role, department_id, position_id, hire_date)
       VALUES ($1, $2, '-', $3::user_role, $4, 1, '2026-01-01') RETURNING id`,
      [name, `t_${rand}_${name.length}${role}`, role, dept])).id
    await q(`INSERT INTO work_schedules (employee_id, weekday, start_time, end_time) SELECT $1, d, '09:00', '18:00' FROM generate_series(1, 7) d`, [id])
    return id
  }
  const mgr = await mk('Тест Керівник', 'manager', deptId)
  const emp = await mk('Тест Працівник', 'employee', deptId)
  const emp2 = await mk('Тест Забудько', 'employee', deptId)
  const emp3 = await mk('Тест Спостерігач', 'employee', deptId)
  const testIds = [mgr, emp, emp2, emp3]
  await q('UPDATE departments SET manager_id = $2 WHERE id = $1', [deptId, mgr])
  console.log(`Тестовий відділ #${deptId}, працівники ${testIds.join(', ')}, журнал після #${auditBefore}\n`)

  let leaveId = 0
  try {
    // 1–4: зміна
    await step(1, 'Прихід відкриває зміну', async () => {
      await handlers['time.checkIn'].run(ctx, { userId: emp })
      const e = await one<{ check_out: Date | null; is_late: boolean }>('SELECT check_out, is_late FROM time_entries WHERE employee_id = $1', [emp])
      assert(e.check_out === null, 'зміна має бути відкритою')
      return `відкрита зміна, is_late=${e.is_late} (рахує тригер)`
    })
    await step(2, 'Повторний прихід відхиляється (CONFLICT)', async () => {
      await expectCode(handlers['time.checkIn'].run(ctx, { userId: emp }), 'CONFLICT')
      // той самий захист на рівні БД: тригер trg_single_open_entry
      await expectCode(q('INSERT INTO time_entries (employee_id, check_in) VALUES ($1, now())', [emp]), 'CONFLICT')
    })
    await step(3, 'Перерва й продовження', async () => {
      await handlers['time.toggleBreak'].run(ctx, { userId: emp })
      const open = await one<{ n: number }>('SELECT count(*)::int n FROM breaks b JOIN time_entries t ON t.id = b.time_entry_id WHERE t.employee_id = $1 AND b.ended_at IS NULL', [emp])
      assert(open.n === 1, 'перерва має бути відкритою')
      await handlers['time.toggleBreak'].run(ctx, { userId: emp })
      const closed = await one<{ n: number }>('SELECT count(*)::int n FROM breaks b JOIN time_entries t ON t.id = b.time_entry_id WHERE t.employee_id = $1 AND b.ended_at IS NOT NULL', [emp])
      assert(closed.n === 1, 'перерва має завершитись')
    })
    await step(4, 'Вихід закриває зміну', async () => {
      await handlers['time.checkOut'].run(ctx, { userId: emp })
      const e = await one<{ check_out: Date | null; duration_min: number | null }>('SELECT check_out, duration_min FROM time_entries WHERE employee_id = $1', [emp])
      assert(e.check_out !== null && e.duration_min !== null, 'вихід і тривалість мають бути записані (trg_calc_duration)')
      return `duration_min=${e.duration_min}`
    })

    // 5–6: заявки
    await step(5, 'Заявка з кінцем раніше початку відхиляється', async () => {
      const bad = { employeeId: emp, type: 'timeoff' as const, dateFrom: '2027-03-10', dateTo: '2027-03-09', comment: '' }
      // сервер (zod) і сама БД (CHECK) — окремо; payload із зовнішнього входу перевіряє parsePayload
      const { parsePayload } = await import('./schemas.ts')
      assert((() => { try { parsePayload('leave.submit', { userId: emp, leave: bad }) } catch (e) { return (e as AppError).code === 'VALIDATION' } return false })(), 'zod має відхилити')
      await expectCode(q("INSERT INTO leave_requests (employee_id, type, date_from, date_to) VALUES ($1, 'timeoff', '2027-03-10', '2027-03-09')", [emp]), 'VALIDATION', 'dateTo')
    })
    await step(6, 'Перетин із затвердженою відпусткою відхиляється', async () => {
      await handlers['leave.submit'].run(ctx, { userId: emp, leave: { employeeId: emp, type: 'vacation', dateFrom: '2027-06-07', dateTo: '2027-06-11', comment: 'тест' } })
      leaveId = (await one<{ id: number }>('SELECT id FROM leave_requests WHERE employee_id = $1', [emp])).id
      await expectCode(
        handlers['leave.submit'].run(ctx, { userId: emp, leave: { employeeId: emp, type: 'timeoff', dateFrom: '2027-06-09', dateTo: '2027-06-09', comment: '' } }),
        'OVERLAP',
      )
    })
    await step(7, 'Керівник не вирішує заявку чужого відділу', async () => {
      await expectCode(handlers['leave.decide'].run(ctx, { userId: otherManager, id: leaveId, status: 'approved', reviewComment: '' }), 'FORBIDDEN')
      await expectCode(handlers['leave.decide'].run(ctx, { userId: mgr, id: leaveId, status: 'rejected', reviewComment: '' }), 'VALIDATION', 'reviewComment')
      await handlers['leave.decide'].run(ctx, { userId: mgr, id: leaveId, status: 'approved', reviewComment: 'ок' })
      const l = await one<{ status: string; reviewed_by: number }>('SELECT status, reviewed_by FROM leave_requests WHERE id = $1', [leaveId])
      assert(l.status === 'approved' && l.reviewed_by === mgr, 'свій керівник затверджує')
      return 'чужий керівник → FORBIDDEN, свій → затверджено'
    })

    // 8–9: звіт
    await step(8, 'Звіт понад 1 рік відхиляється', async () => {
      await expectCode(handlers['report.department'].run(ctx, { userId: mgr, departmentId: deptId, from: '2025-01-01', to: '2026-12-31' }), 'VALIDATION', 'to')
      await expectCode(handlers['report.department'].run(ctx, { userId: emp, departmentId: deptId, from: '2026-12-01', to: '2026-12-10' }), 'FORBIDDEN')
    })
    await step(9, 'Звіт збігається з fn_department_report і з сирими даними', async () => {
      // Відома зміна: 09:00–17:30 із перервою 30 хв (за часом підприємства) = 480 хв відпрацьовано.
      const past = await one<{ d: string }>("SELECT ((now() AT TIME ZONE fn_tz())::date - 3)::text AS d")
      const eid = (await one<{ id: number }>("INSERT INTO time_entries (employee_id, check_in) VALUES ($1, (($2::date + time '09:00') AT TIME ZONE fn_tz())) RETURNING id", [emp, past.d])).id
      await q("INSERT INTO breaks (time_entry_id, started_at, ended_at) VALUES ($1, (($2::date + time '13:00') AT TIME ZONE fn_tz()), (($2::date + time '13:30') AT TIME ZONE fn_tz()))", [eid, past.d])
      await q("UPDATE time_entries SET check_out = (($2::date + time '17:30') AT TIME ZONE fn_tz()) WHERE id = $1", [eid, past.d])
      const known = await one<{ duration_min: number }>('SELECT duration_min FROM time_entries WHERE id = $1', [eid])
      assert(known.duration_min === 480, `trg_calc_duration: очікували 480 хв, отримали ${known.duration_min}`)
      const from = '2026-01-01'
      const to = new Date().toISOString().slice(0, 10)
      const api = (await handlers['report.department'].run(ctx, { userId: mgr, departmentId: deptId, from, to })) as { rows: { employeeId: number; minutes: number; late: number }[] }
      const fn = await q<{ employee_id: number; worked_minutes: number; late_count: number }>('SELECT employee_id, worked_minutes, late_count FROM fn_department_report($1, $2, $3)', [deptId, from, to])
      assert(api.rows.length === fn.length, 'кількість рядків')
      for (const r of fn) {
        const a = api.rows.find((x) => x.employeeId === r.employee_id)
        assert(a && a.minutes === r.worked_minutes && a.late === r.late_count, `розбіжність по працівнику ${r.employee_id}`)
      }
      const raw = await one<{ s: number | null }>("SELECT sum(duration_min)::int s FROM time_entries WHERE employee_id = $1 AND check_out IS NOT NULL", [emp])
      const mine = api.rows.find((x) => x.employeeId === emp)
      assert(mine && mine.minutes === (raw.s ?? 0), `звіт ${mine?.minutes} ≠ сума duration_min ${raw.s}`)
      assert(mine.minutes >= 480, 'звіт має містити відому зміну (480 хв)')
      return `працівник: ${mine.minutes} хв (відома зміна 480 хв, duration_min перевірено)`
    })

    // 10–12: адмін
    await step(10, 'ПІБ коротший за 3 символи відхиляється', async () => {
      const person = { id: 0, fullName: 'Аб', role: 'employee' as const, departmentId: deptId, positionId: 1, hireDate: '2026-12-01', isActive: true }
      const { parsePayload } = await import('./schemas.ts')
      assert((() => { try { parsePayload('employee.save', { userId: admin, employee: person }) } catch (e) { return (e as AppError).field === 'fullName' } return false })(), 'zod має відхилити fullName')
      await expectCode(q("UPDATE employees SET full_name = 'Аб' WHERE id = $1", [emp]), 'VALIDATION', 'fullName')
    })
    await step(11, 'Корекція з виходом раніше за прихід відхиляється', async () => {
      const e = await one<{ id: number; check_in: Date }>('SELECT id, check_in FROM time_entries WHERE employee_id = $1', [emp])
      const before = new Date(e.check_in.getTime() - 3600000).toISOString()
      await expectCode(handlers['entry.correct'].run(ctx, { userId: admin, entry: { id: e.id, checkIn: e.check_in.toISOString(), checkOut: before }, reason: 'тест' }), 'VALIDATION', 'checkOut')
      await expectCode(q('UPDATE time_entries SET check_out = check_in - interval \'1 hour\' WHERE id = $1', [e.id]), 'VALIDATION', 'checkOut') // trg_calc_duration
    })
    await step(12, 'Дії адміна потрапляють у журнал', async () => {
      await handlers['employee.save'].run(ctx, { userId: admin, employee: { id: emp3, fullName: 'Тест Спостерігач-Журнал', role: 'employee', departmentId: deptId, positionId: 1, hireDate: '2026-01-01', isActive: true } })
      const e = await one<{ id: number; check_in: Date; check_out: Date }>('SELECT id, check_in, check_out FROM time_entries WHERE employee_id = $1', [emp])
      await handlers['entry.correct'].run(ctx, { userId: admin, entry: { id: e.id, checkIn: e.check_in.toISOString(), checkOut: new Date(e.check_out.getTime() + 600000).toISOString() }, reason: 'тест журналу' })
      const log = (await buildSnapshot(pool)).log.filter((l) => l.actor.length > 0)
      const edit = log.find((l) => l.action === 'Редагування' && l.object === 'Тест Спостерігач-Журнал')
      const corr = log.find((l) => l.action === 'Корекція' && l.change.includes('тест журналу'))
      assert(edit && corr, 'у журналі мають бути «Редагування» і «Корекція»')
      const raw = await one<{ n: number }>('SELECT count(*)::int n FROM audit_log WHERE id > $1 AND changed_by = $2', [auditBefore, admin])
      assert(raw.n >= 2, 'у audit_log мають бути рядки з changed_by = адмін')
      return `у журналі: «${edit.action}», «${corr.action}» (${edit.actor})`
    })

    // 13: автозакриття
    await step(13, 'Автозакриття забутої зміни о 21:00', async () => {
      const day = await one<{ d: string }>("SELECT ((now() AT TIME ZONE fn_tz())::date - 1)::text AS d")
      const id = (await one<{ id: number }>(
        "INSERT INTO time_entries (employee_id, check_in) VALUES ($1, (($2::date + time '09:30') AT TIME ZONE fn_tz())) RETURNING id", [emp2, day.d])).id
      await closeStaleShifts(pool)
      const e = await one<{ check_out: Date | null; at21: Date }>(
        "SELECT check_out, (($2::date + time '21:00') AT TIME ZONE fn_tz()) AS at21 FROM time_entries WHERE id = $1", [id, day.d])
      assert(e.check_out !== null, 'зміну не закрито')
      assert(e.check_out.getTime() === e.at21.getTime(), `вихід ${e.check_out.toISOString()} ≠ 21:00 (${e.at21.toISOString()})`)
      const log = await one<{ changed_by: number | null; label: string }>("SELECT changed_by, label FROM audit_log WHERE id > $1 AND label = 'Автозакриття' ORDER BY id DESC LIMIT 1", [auditBefore])
      assert(log.changed_by === null, 'автозакриття пише «Система» (changed_by = NULL)')
      return `вихід ${e.check_out.toISOString()}, журнал: Система`
    })

    // 14: push
    await step(14, 'Push: другий клієнт бачить прихід без перезавантаження', async () => {
      const server = await startServer(pool, 0)
      const open = (): Promise<WebSocket> =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`ws://localhost:${server.port}`)
          ws.once('open', () => resolve(ws))
          ws.once('error', reject)
        })
      const [a, b] = await Promise.all([open(), open()])
      try {
        const gotPush = new Promise<string>((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('push не надійшов за 3 с')), 3000)
          b.on('message', (raw) => {
            const m = JSON.parse(raw.toString()) as { type: string; event?: string }
            if (m.type === 'event') {
              clearTimeout(t)
              resolve(m.event ?? '')
            }
          })
        })
        await new Promise<void>((resolve, reject) => {
          a.on('message', (raw) => {
            const m = JSON.parse(raw.toString()) as { requestId?: string; ok?: boolean; error?: { message: string } }
            if (m.requestId !== 'p1') return
            if (m.ok) resolve()
            else reject(new Error(m.error?.message))
          })
          a.send(JSON.stringify({ type: 'time.checkIn', requestId: 'p1', payload: { userId: emp2 } }))
        })
        const event = await gotPush
        const snap = await new Promise<{ entries: { employeeId: number; checkOut: string | null }[] }>((resolve) => {
          b.on('message', (raw) => {
            const m = JSON.parse(raw.toString()) as { requestId?: string; payload?: never }
            if (m.requestId === 's1') resolve(m.payload as never)
          })
          b.send(JSON.stringify({ type: 'snapshot.get', requestId: 's1', payload: {} }))
        })
        assert(snap.entries.some((x) => x.employeeId === emp2 && x.checkOut === null), 'клієнт B має бачити відкриту зміну')
        return `подія «${event}» дійшла до B, знімок B містить прихід`
      } finally {
        a.close()
        b.close()
        await server.close()
      }
    })
  } finally {
    // ── прибирання ──
    await q('UPDATE departments SET manager_id = NULL WHERE id = $1', [deptId])
    await q('DELETE FROM time_entries WHERE employee_id = ANY($1)', [testIds])
    await q('DELETE FROM leave_requests WHERE employee_id = ANY($1)', [testIds])
    await q('DELETE FROM work_schedules WHERE employee_id = ANY($1)', [testIds])
    await q('DELETE FROM employees WHERE id = ANY($1)', [testIds])
    await q('DELETE FROM departments WHERE id = $1', [deptId])
    await q('DELETE FROM audit_log WHERE id > $1', [auditBefore])
    await pool.end()
  }

  const failed = results.filter((r) => !r.ok)
  console.log(`\nРезультат: ${results.length - failed.length}/${results.length} пройдено`)
  if (failed.length) process.exitCode = 1
}

main().catch((e) => {
  console.error('Помилка тестів:', safeMessage(e))
  process.exitCode = 1
})
