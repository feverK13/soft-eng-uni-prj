import { ValidationError, type Department, type Employee, type LeaveRequest, type LeaveStatus, type TimeEntry } from '../models'
import type { ApiClient, ConnectionStatus, Schedule, Snapshot } from './ApiClient'
import { hydrate } from './hydrate'
import type { DbDto } from './seed'

// Клієнт WebSocket з тим самим інтерфейсом ApiClient, що й MockApi (D5, D28, D32): екрани не змінюються.
// Протокол (D33): запит {type, requestId, payload}; відповідь {type, requestId, ok, payload | error};
// push {type:'event', event:'changed'} — знімок перечитується.

type Pending = { resolve: (payload: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
type ServerError = { code: string; message: string; field?: string }
type Reply =
  | { type: string; requestId: string; ok: true; payload: unknown }
  | { type: string; requestId: string; ok: false; error: ServerError }
type PushEvent = { type: 'event'; event: string }

const REQUEST_TIMEOUT_MS = 15000
const BACKOFF_START_MS = 500
const BACKOFF_MAX_MS = 10000

const EMPTY: Snapshot = { employees: [], departments: [], positions: [], schedules: [], entries: [], leaves: [], log: [] }

const newRequestId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`)

/** Помилка сервера → помилка, яку показує UI: ValidationError для полів форм, решта — текст як у MockApi. */
function toError(e: ServerError): Error {
  if (e.code === 'VALIDATION' && e.field) return new ValidationError(e.field, e.message)
  if (e.code === 'CONFLICT' || e.code === 'OVERLAP') return new Error(`CONFLICT: ${e.message}`)
  return new Error(e.message)
}

export class WsApi implements ApiClient {
  private snapshot: Snapshot = EMPTY
  private status: ConnectionStatus = 'connecting'
  private listeners = new Set<() => void>()
  private statusListeners = new Set<() => void>()
  private pending = new Map<string, Pending>()
  private socket: WebSocket | null = null
  private retry = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private refreshing: Promise<void> | null = null
  private refreshAgain = false
  private closed = false
  private readonly url: string

  constructor(url: string) {
    this.url = url
    this.connect()
  }

  // Стрілкові поля: методи передаються в useSyncExternalStore без bind.
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = () => this.snapshot

  subscribeStatus = (listener: () => void) => {
    this.statusListeners.add(listener)
    return () => {
      this.statusListeners.delete(listener)
    }
  }

  getStatus = () => this.status

  /** Закрити з'єднання без перепідключення (для тестів). */
  dispose() {
    this.closed = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.socket?.close()
  }

  // ── з'єднання ──

  private setStatus(next: ConnectionStatus) {
    if (this.status === next) return
    this.status = next
    this.statusListeners.forEach((l) => l())
  }

  private connect() {
    if (this.closed) return
    this.setStatus(this.retry === 0 ? 'connecting' : 'reconnecting')
    const ws = new WebSocket(this.url)
    this.socket = ws
    ws.onopen = () => {
      this.retry = 0
      this.setStatus('open')
      void this.refresh().catch(() => undefined)
    }
    ws.onmessage = (ev) => this.onMessage(String(ev.data))
    ws.onclose = () => {
      if (this.socket !== ws) return
      this.socket = null
      this.failPending(new Error("Немає зв'язку з сервером"))
      if (this.closed) return
      this.setStatus('reconnecting')
      const delay = Math.min(BACKOFF_START_MS * 2 ** this.retry, BACKOFF_MAX_MS)
      this.retry++
      this.reconnectTimer = setTimeout(() => this.connect(), delay)
    }
    ws.onerror = () => {
      // подробиці дає onclose; браузер не повідомляє причину
    }
  }

  private failPending(error: Error) {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(error)
    }
    this.pending.clear()
  }

  private onMessage(text: string) {
    let msg: Reply | PushEvent
    try {
      msg = JSON.parse(text) as Reply | PushEvent
    } catch {
      return
    }
    if (msg.type === 'event') {
      if ((msg as PushEvent).event === 'changed') void this.refresh().catch(() => undefined)
      return
    }
    const reply = msg as Reply
    const p = this.pending.get(reply.requestId)
    if (!p) return
    this.pending.delete(reply.requestId)
    clearTimeout(p.timer)
    if (reply.ok) p.resolve(reply.payload)
    else p.reject(toError(reply.error))
  }

  private request<T = unknown>(type: string, payload: unknown): Promise<T> {
    const ws = this.socket
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error("Немає зв'язку з сервером"))
    return new Promise<T>((resolve, reject) => {
      const requestId = newRequestId()
      const timer = setTimeout(() => {
        this.pending.delete(requestId)
        reject(new Error('Сервер не відповів вчасно'))
      }, REQUEST_TIMEOUT_MS)
      this.pending.set(requestId, { resolve: resolve as (p: unknown) => void, reject, timer })
      ws.send(JSON.stringify({ type, requestId, payload }))
    })
  }

  /** Зміна: після успіху знімок оновлюється ще до повернення, тож екран одразу бачить результат. */
  private async command(type: string, payload: unknown): Promise<void> {
    await this.request(type, payload)
    await this.refresh().catch(() => undefined)
  }

  /** Перечитати знімок. Паралельні виклики зливаються: якщо під час читання прийшов ще один push, читаємо ще раз. */
  private refresh(): Promise<void> {
    if (this.refreshing) {
      this.refreshAgain = true
      return this.refreshing
    }
    this.refreshing = (async () => {
      try {
        do {
          this.refreshAgain = false
          const dto = await this.request<DbDto>('snapshot.get', {})
          this.snapshot = hydrate(dto)
          this.listeners.forEach((l) => l())
        } while (this.refreshAgain)
      } finally {
        this.refreshing = null
      }
    })()
    return this.refreshing
  }

  // ── працівник ──

  checkIn(employeeId: number) {
    return this.command('time.checkIn', { userId: employeeId })
  }
  toggleBreak(employeeId: number) {
    return this.command('time.toggleBreak', { userId: employeeId })
  }
  checkOut(employeeId: number) {
    return this.command('time.checkOut', { userId: employeeId })
  }

  submitLeave(request: LeaveRequest) {
    request.validate()
    return this.command('leave.submit', {
      userId: request.employeeId,
      leave: {
        employeeId: request.employeeId,
        type: request.type,
        dateFrom: request.dateFrom,
        dateTo: request.dateTo,
        comment: request.comment,
      },
    })
  }

  // ── керівник ──

  decideLeave(id: number, status: LeaveStatus, reviewComment: string, reviewerId: number) {
    return this.command('leave.decide', { userId: reviewerId, id, status, reviewComment })
  }

  // ── адмін ──

  saveEmployee(actorId: number, employee: Employee) {
    employee.validate()
    return this.command('employee.save', {
      userId: actorId,
      employee: {
        id: employee.id,
        fullName: employee.fullName,
        role: employee.role,
        departmentId: employee.departmentId,
        positionId: employee.positionId,
        hireDate: employee.hireDate,
        isActive: employee.isActive,
      },
    })
  }
  deleteEmployee(actorId: number, id: number) {
    return this.command('employee.delete', { userId: actorId, id })
  }
  saveDepartment(actorId: number, department: Department) {
    department.validate()
    return this.command('department.save', {
      userId: actorId,
      department: { id: department.id, name: department.name, managerId: department.managerId },
    })
  }
  deleteDepartment(actorId: number, id: number) {
    return this.command('department.delete', { userId: actorId, id })
  }
  savePosition(actorId: number, input: { id?: number; title: string }) {
    return this.command('position.save', { userId: actorId, id: input.id, title: input.title })
  }
  deletePosition(actorId: number, id: number) {
    return this.command('position.delete', { userId: actorId, id })
  }
  saveSchedule(actorId: number, schedule: Schedule) {
    return this.command('schedule.save', {
      userId: actorId,
      employeeId: schedule.employeeId,
      start: schedule.start,
      end: schedule.end,
      days: schedule.days,
    })
  }
  correctEntry(actorId: number, entry: TimeEntry, reason: string) {
    entry.validate()
    return this.command('entry.correct', {
      userId: actorId,
      entry: {
        id: entry.id,
        checkIn: entry.checkIn.toISOString(),
        checkOut: entry.checkOut ? entry.checkOut.toISOString() : null,
      },
      reason,
    })
  }

  resetDemo() {
    return this.command('demo.reset', {})
  }
}
