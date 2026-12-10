import type {
  Department,
  Employee,
  LeaveRequest,
  LeaveStatus,
  Position,
  TimeEntry,
} from '../models'

// Контракт між екранами й даними (D5, D28). ЛР2: реалізація MockApi (localStorage);
// ЛР3: клієнт WebSocket з тим самим інтерфейсом — екрани не міняються.
//
// Читання — синхронне зі знімка (getSnapshot + subscribe): у ЛР3 знімок оновлюватиметься push-повідомленнями.
// Зміни — асинхронні команди; помилка (ValidationError / Error) кидається і показується користувачу.

export type LogCategory = 'employees' | 'departments' | 'schedules' | 'corrections'

export type LogEntry = {
  id: number
  at: Date
  actor: string
  action: string
  category: LogCategory
  object: string
  change: string
}

/** Стан зв'язку з сервером (лише для реалізацій із мережею). */
export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting'

export type Schedule = { employeeId: number; start: string; end: string; days: number[] }

/** Незмінний знімок усіх даних. Нова версія створюється після кожної зміни. */
export type Snapshot = {
  employees: Employee[]
  departments: Department[]
  positions: Position[]
  schedules: Schedule[]
  entries: TimeEntry[]
  leaves: LeaveRequest[]
  log: LogEntry[]
}

export interface ApiClient {
  subscribe(listener: () => void): () => void
  getSnapshot(): Snapshot
  /** Необов'язково: WsApi повідомляє про стан з'єднання, MockApi завжди «на зв'язку». */
  getStatus?(): ConnectionStatus
  subscribeStatus?(listener: () => void): () => void

  // Працівник
  checkIn(employeeId: number): Promise<void>
  toggleBreak(employeeId: number): Promise<void>
  checkOut(employeeId: number): Promise<void>
  /** Приймає екземпляр моделі (чернетку форми); id призначає API. */
  submitLeave(request: LeaveRequest): Promise<void>

  // Керівник
  decideLeave(id: number, status: LeaveStatus, reviewComment: string, reviewerId: number): Promise<void>

  // Адмін (actorId — хто виконує, потрапляє в журнал)
  /** id === 0 — новий запис, інакше редагування. */
  saveEmployee(actorId: number, employee: Employee): Promise<void>
  deleteEmployee(actorId: number, id: number): Promise<void>
  saveDepartment(actorId: number, department: Department): Promise<void>
  deleteDepartment(actorId: number, id: number): Promise<void>
  savePosition(actorId: number, input: { id?: number; title: string }): Promise<void>
  deletePosition(actorId: number, id: number): Promise<void>
  saveSchedule(actorId: number, schedule: Schedule): Promise<void>
  /** entry — відредагована копія наявного запису (той самий id); reason потрапляє в журнал. */
  correctEntry(actorId: number, entry: TimeEntry, reason: string): Promise<void>

  /** Повернути демо-дані до початкових. */
  resetDemo(): Promise<void>
}
