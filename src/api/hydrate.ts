import { Department, Employee, LeaveRequest, TimeEntry } from '../models'
import type { Snapshot } from './ApiClient'
import type { DbDto } from './seed'

// Плоскі DTO → екземпляри моделей. Спільне для MockApi (localStorage) і WsApi (відповідь сервера).

export function hydrate(db: DbDto): Snapshot {
  return {
    employees: db.employees.map((e) => new Employee(e)),
    departments: db.departments.map((d) => new Department(d.id, d.name, d.managerId)),
    positions: db.positions,
    schedules: db.schedules,
    entries: db.entries.map(
      (e) =>
        new TimeEntry({
          id: e.id,
          employeeId: e.employeeId,
          checkIn: new Date(e.checkIn),
          checkOut: e.checkOut ? new Date(e.checkOut) : null,
          breaks: e.breaks.map((b) => ({ start: new Date(b.start), end: b.end ? new Date(b.end) : null })),
          isLate: e.isLate,
        }),
    ),
    leaves: db.leaves.map((l) => new LeaveRequest(l)),
    log: db.log.map((l) => ({ ...l, at: new Date(l.at) })),
  }
}
