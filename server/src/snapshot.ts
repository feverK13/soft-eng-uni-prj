import type pg from 'pg'

// Знімок усіх даних для екранів: той самий вигляд, що DbDto клієнта (src/api/seed.ts).
// Тут відбувається відображення схеми ЛР1 на клієнтські моделі (D34): графік → days[], перерви → масив, журнал → LogEntry.

type LogCategory = 'employees' | 'departments' | 'schedules' | 'corrections'

export type SnapshotDto = {
  employees: { id: number; fullName: string; role: string; departmentId: number; positionId: number; hireDate: string; isActive: boolean }[]
  departments: { id: number; name: string; managerId: number | null }[]
  positions: { id: number; title: string }[]
  schedules: { employeeId: number; start: string; end: string; days: number[] }[]
  entries: {
    id: number
    employeeId: number
    checkIn: string
    checkOut: string | null
    breaks: { start: string; end: string | null }[]
    isLate: boolean
  }[]
  leaves: {
    id: number
    employeeId: number
    type: string
    dateFrom: string
    dateTo: string
    status: string
    comment: string
    reviewedBy: number | null
    reviewComment: string
  }[]
  log: { id: number; at: string; actor: string; action: string; category: LogCategory; object: string; change: string }[]
}

const CATEGORY: Record<string, LogCategory> = {
  employees: 'employees',
  departments: 'departments',
  positions: 'departments', // як у MockApi: посади показуються разом із відділами
  work_schedules: 'schedules',
  time_entries: 'corrections',
}

const LOG_LIMIT = 500

export async function buildSnapshot(pool: pg.Pool): Promise<SnapshotDto> {
  const c = await pool.connect()
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const q = async <T extends pg.QueryResultRow>(sql: string) => (await c.query<T>(sql)).rows
    const [employees, departments, positions, schedRows, entries, leaves, log] = await Promise.all([
      q<{ id: number; full_name: string; role: string; department_id: number; position_id: number; hire_date: string; is_active: boolean }>(
        'SELECT id, full_name, role, department_id, position_id, hire_date, is_active FROM employees ORDER BY id',
      ),
      q<{ id: number; name: string; manager_id: number | null }>('SELECT id, name, manager_id FROM departments ORDER BY id'),
      q<{ id: number; title: string }>('SELECT id, title FROM positions ORDER BY id'),
      q<{ employee_id: number; weekday: number; start: string; end: string }>(
        `SELECT employee_id, weekday, to_char(start_time, 'HH24:MI') AS start, to_char(end_time, 'HH24:MI') AS "end"
           FROM work_schedules ORDER BY employee_id, weekday`,
      ),
      q<{ id: number; employee_id: number; check_in: Date; check_out: Date | null; is_late: boolean; breaks: { s: string; e: string | null }[] }>(
        `SELECT te.id, te.employee_id, te.check_in, te.check_out, te.is_late,
                coalesce((SELECT json_agg(json_build_object('s', b.started_at, 'e', b.ended_at) ORDER BY b.started_at, b.id)
                            FROM breaks b WHERE b.time_entry_id = te.id), '[]'::json) AS breaks
           FROM time_entries te ORDER BY te.id`,
      ),
      q<{
        id: number; employee_id: number; type: string; date_from: string; date_to: string; status: string
        comment: string; reviewed_by: number | null; review_comment: string
      }>(
        'SELECT id, employee_id, type, date_from, date_to, status, comment, reviewed_by, review_comment FROM leave_requests ORDER BY id',
      ),
      q<{ id: number; changed_at: Date; actor: string | null; label: string; table_name: string; object_name: string | null; details: string | null }>(
        `SELECT a.id, a.changed_at, e.full_name AS actor, a.label, a.table_name, a.object_name, a.details
           FROM audit_log a LEFT JOIN employees e ON e.id = a.changed_by
          WHERE a.label IS NOT NULL ORDER BY a.id DESC LIMIT ${LOG_LIMIT}`,
      ),
    ])
    await c.query('COMMIT')

    // Графік: у БД рядок на день тижня, у клієнта один запис на працівника (початок/кінець спільні для всіх днів).
    const schedules = new Map<number, SnapshotDto['schedules'][number]>()
    for (const r of schedRows) {
      const s = schedules.get(r.employee_id)
      if (s) s.days.push(r.weekday)
      else schedules.set(r.employee_id, { employeeId: r.employee_id, start: r.start, end: r.end, days: [r.weekday] })
    }

    return {
      employees: employees.map((e) => ({
        id: e.id,
        fullName: e.full_name,
        role: e.role,
        departmentId: e.department_id,
        positionId: e.position_id,
        hireDate: e.hire_date,
        isActive: e.is_active,
      })),
      departments: departments.map((d) => ({ id: d.id, name: d.name, managerId: d.manager_id })),
      positions,
      schedules: [...schedules.values()],
      entries: entries.map((e) => ({
        id: e.id,
        employeeId: e.employee_id,
        checkIn: e.check_in.toISOString(),
        checkOut: e.check_out ? e.check_out.toISOString() : null,
        breaks: e.breaks.map((b) => ({ start: new Date(b.s).toISOString(), end: b.e ? new Date(b.e).toISOString() : null })),
        isLate: e.is_late,
      })),
      leaves: leaves.map((l) => ({
        id: l.id,
        employeeId: l.employee_id,
        type: l.type,
        dateFrom: l.date_from,
        dateTo: l.date_to,
        status: l.status,
        comment: l.comment,
        reviewedBy: l.reviewed_by,
        reviewComment: l.review_comment,
      })),
      log: log.map((l) => ({
        id: l.id,
        at: l.changed_at.toISOString(),
        actor: l.actor ?? 'Система',
        action: l.label,
        category: CATEGORY[l.table_name] ?? 'employees',
        object: l.object_name ?? '',
        change: l.details ?? '',
      })),
    }
  } catch (e) {
    await c.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    c.release()
  }
}
