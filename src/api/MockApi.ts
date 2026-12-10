import { fmtDate, fmtTime, isoDate } from '../lib/utils'
import {
  Department,
  Employee,
  LeaveRequest,
  TimeEntry,
  ValidationError,
  type LeaveStatus,
  type Position,
} from '../models'
import type { ApiClient, LogCategory, Schedule, Snapshot } from './ApiClient'
import { buildSeed, type DbDto } from './seed'

// Реалізація ApiClient без сервера (ЛР2, D28): дані живуть у пам'яті й дзеркаляться в localStorage.
// Правила нижче повторюють тригери БД: конфлікти, відсутність відкритої зміни, права на рішення тощо.

const STORAGE_KEY = 'worktime-db-v1'
const AUTO_CLOSE_TIME = '21:00' // автозакриття забутої зміни: перепрацювання можливі, але до розумної межі
const LATE_AFTER_MINUTES = 10 // запізнення: пізніше за початок графіка на стільки хвилин
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const nextId = (items: { id: number }[]) => items.reduce((m, i) => Math.max(m, i.id), 0) + 1
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

// ── DTO ↔ моделі ──────────────────────────────────────────────────────────

function hydrate(db: DbDto): Snapshot {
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

function dehydrate(s: Snapshot): DbDto {
  return {
    employees: s.employees.map((e) => ({
      id: e.id,
      fullName: e.fullName,
      role: e.role,
      departmentId: e.departmentId,
      positionId: e.positionId,
      hireDate: e.hireDate,
      isActive: e.isActive,
    })),
    departments: s.departments.map((d) => ({ id: d.id, name: d.name, managerId: d.managerId })),
    positions: s.positions,
    schedules: s.schedules,
    entries: s.entries.map((e) => ({
      id: e.id,
      employeeId: e.employeeId,
      checkIn: e.checkIn.toISOString(),
      checkOut: e.checkOut ? e.checkOut.toISOString() : null,
      breaks: e.breaks.map((b) => ({ start: b.start.toISOString(), end: b.end ? b.end.toISOString() : null })),
      isLate: e.isLate,
    })),
    leaves: s.leaves.map((l) => ({
      id: l.id,
      employeeId: l.employeeId,
      type: l.type,
      dateFrom: l.dateFrom,
      dateTo: l.dateTo,
      status: l.status,
      comment: l.comment,
      reviewedBy: l.reviewedBy,
      reviewComment: l.reviewComment,
    })),
    log: s.log.map((l) => ({ ...l, at: l.at.toISOString() })),
  }
}

function load(): Snapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return hydrate(JSON.parse(raw) as DbDto)
  } catch {
    // пошкоджені дані в сховищі — починаємо з демо-даних
  }
  return hydrate(buildSeed())
}

// ── MockApi ───────────────────────────────────────────────────────────────

export class MockApi implements ApiClient {
  private state: Snapshot
  private listeners = new Set<() => void>()

  constructor() {
    this.state = load()
    this.closeStaleShifts()
  }

  // Стрілкові поля: методи передаються в useSyncExternalStore без bind.
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = () => this.state

  private commit(patch: Partial<Snapshot>) {
    this.state = { ...this.state, ...patch }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(dehydrate(this.state)))
    } catch {
      // сховище недоступне чи переповнене — працюємо лише в пам'яті
    }
    this.listeners.forEach((l) => l())
  }

  private logged(actorId: number, action: string, category: LogCategory, object: string, change: string) {
    const actor = this.state.employees.find((e) => e.id === actorId)?.fullName ?? 'Система'
    return [{ id: nextId(this.state.log), at: new Date(), actor, action, category, object, change }, ...this.state.log]
  }

  /**
   * Автозакриття: зміна, відкрита в один із попередніх днів (працівник забув вийти), закривається о 21:00
   * того дня (AUTO_CLOSE_TIME); відкрита перерва закривається тим самим часом. У журнал пише «Система».
   * Викликається при старті та перед кожною командою зміни (у ЛР3 це робитиме сервер за розкладом).
   */
  private closeStaleShifts(now = new Date()) {
    const today = isoDate(now)
    const stale = this.state.entries.filter((e) => e.isOpen && isoDate(e.checkIn) < today)
    if (stale.length === 0) return
    let log = this.state.log
    const closed = new Map<number, TimeEntry>()
    for (const e of stale) {
      const emp = this.state.employees.find((x) => x.id === e.employeeId)
      const day = isoDate(e.checkIn)
      let end = new Date(`${day}T${AUTO_CLOSE_TIME}`)
      if (end <= e.checkIn) end = new Date(e.checkIn.getTime() + 60000) // прийшов після 21:00
      const next = new TimeEntry({
        id: e.id,
        employeeId: e.employeeId,
        checkIn: e.checkIn,
        breaks: e.breaks.map((b) => ({ start: b.start, end: b.end ?? end })),
        isLate: e.isLate,
      })
      next.checkOut = end
      closed.set(e.id, next)
      log = [
        {
          id: nextId(log),
          at: now,
          actor: 'Система',
          action: 'Автозакриття',
          category: 'corrections' as LogCategory,
          object: `${emp?.fullName ?? 'Працівник'}, ${fmtDate(day)}`,
          change: `зміну не закрито — вихід автоматично о ${fmtTime(end)}`,
        },
        ...log,
      ]
    }
    this.commit({ entries: this.state.entries.map((e) => closed.get(e.id) ?? e), log })
  }

  private openEntry(employeeId: number) {
    return this.state.entries.find((e) => e.employeeId === employeeId && e.isOpen)
  }

  private replaceEntry(next: TimeEntry) {
    return this.state.entries.map((e) => (e.id === next.id ? next : e))
  }

  private employee(id: number) {
    const e = this.state.employees.find((x) => x.id === id)
    if (!e) throw new Error('Працівника не знайдено')
    return e
  }

  // ── працівник ──

  async checkIn(employeeId: number) {
    await sleep(120)
    this.closeStaleShifts()
    const emp = this.employee(employeeId)
    if (emp.role === 'admin') throw new Error('Адміністратор не обліковує свій час')
    if (this.openEntry(employeeId)) throw new Error('CONFLICT: зміна вже відкрита')
    const now = new Date()
    const today = isoDate(now)
    if (this.state.entries.some((e) => e.employeeId === employeeId && isoDate(e.checkIn) === today)) {
      throw new Error('CONFLICT: зміну за сьогодні вже завершено')
    }
    if (this.state.leaves.some((l) => l.employeeId === employeeId && l.status === 'approved' && l.covers(today))) {
      throw new Error('Сьогодні у вас затверджена відсутність')
    }
    const start = this.state.schedules.find((s) => s.employeeId === employeeId)?.start ?? '09:00'
    const isLate = now.getHours() * 60 + now.getMinutes() > minutesOf(start) + LATE_AFTER_MINUTES
    this.commit({ entries: [...this.state.entries, new TimeEntry({ id: nextId(this.state.entries), employeeId, checkIn: now, isLate })] })
  }

  async toggleBreak(employeeId: number) {
    await sleep(120)
    this.closeStaleShifts()
    const entry = this.openEntry(employeeId)
    if (!entry) throw new Error('Немає відкритої зміни')
    const now = new Date()
    const breaks = entry.breaks.map((b) => ({ ...b }))
    const open = breaks.find((b) => b.end === null)
    if (open) open.end = now
    else breaks.push({ start: now, end: null })
    this.commit({
      entries: this.replaceEntry(new TimeEntry({ id: entry.id, employeeId, checkIn: entry.checkIn, breaks, isLate: entry.isLate })),
    })
  }

  async checkOut(employeeId: number) {
    await sleep(120)
    this.closeStaleShifts()
    const entry = this.openEntry(employeeId)
    if (!entry) throw new Error('Немає відкритої зміни')
    const now = new Date()
    const breaks = entry.breaks.map((b) => ({ start: b.start, end: b.end ?? now }))
    const next = new TimeEntry({ id: entry.id, employeeId, checkIn: entry.checkIn, breaks, isLate: entry.isLate })
    next.checkOut = now
    this.commit({ entries: this.replaceEntry(next) })
  }

  async submitLeave(request: LeaveRequest) {
    await sleep(150)
    this.employee(request.employeeId)
    request.validate()
    const clash = this.state.leaves.find(
      (l) =>
        l.employeeId === request.employeeId &&
        l.status !== 'rejected' &&
        l.dateFrom <= request.dateTo &&
        request.dateFrom <= l.dateTo,
    )
    if (clash) {
      throw new Error(`CONFLICT: період перетинається з заявкою ${fmtDate(clash.dateFrom)} – ${fmtDate(clash.dateTo)}`)
    }
    // Зберігаємо власну копію: id призначає API, а статус завжди «Очікує» незалежно від чернетки клієнта.
    const stored = request.clone(nextId(this.state.leaves))
    stored.status = 'pending'
    stored.reviewedBy = null
    stored.reviewComment = ''
    this.commit({ leaves: [...this.state.leaves, stored] })
  }

  // ── керівник ──

  async decideLeave(id: number, status: LeaveStatus, reviewComment: string, reviewerId: number) {
    await sleep(150)
    const req = this.state.leaves.find((l) => l.id === id)
    if (!req) throw new Error('Заявку не знайдено')
    if (req.status !== 'pending') throw new Error('CONFLICT: заявку вже розглянуто')
    const reviewer = this.employee(reviewerId)
    const owner = this.employee(req.employeeId)
    if (reviewer.role !== 'manager') throw new Error('Рішення може ухвалити лише керівник')
    if (reviewer.id === owner.id) throw new Error('Не можна розглядати власну заявку')
    if (owner.role === 'employee' && owner.departmentId !== reviewer.departmentId) {
      throw new Error('Це заявка працівника іншого відділу')
    }
    const comment = reviewComment.trim()
    if (status === 'rejected' && !comment) throw new ValidationError('reviewComment', 'Вкажіть причину відхилення')
    const next = new LeaveRequest({
      id: req.id,
      employeeId: req.employeeId,
      type: req.type,
      dateFrom: req.dateFrom,
      dateTo: req.dateTo,
      status,
      comment: req.comment,
      reviewedBy: reviewerId,
      reviewComment: comment,
    })
    this.commit({ leaves: this.state.leaves.map((l) => (l.id === id ? next : l)) })
  }

  // ── адмін ──

  async saveEmployee(actorId: number, employee: Employee) {
    await sleep(150)
    employee.validate()
    const isNew = employee.id === 0
    const id = isNew ? nextId(this.state.employees) : employee.id
    if (!isNew) this.employee(id)
    const next = employee.clone(id) // власна копія: клієнт не тримає посилання на збережений об'єкт
    if (!isNew) {
      if (id === actorId && (next.role !== 'admin' || !next.isActive)) {
        throw new Error('Не можна позбавити себе прав адміністратора')
      }
      if (next.role !== 'manager' && this.state.departments.some((d) => d.managerId === id)) {
        throw new Error('Спершу призначте іншого керівника відділу')
      }
    }
    if (!this.state.departments.some((d) => d.id === next.departmentId)) throw new ValidationError('departmentId', 'Оберіть відділ')
    if (!this.state.positions.some((p) => p.id === next.positionId)) throw new ValidationError('positionId', 'Оберіть посаду')

    const employees = isNew ? [...this.state.employees, next] : this.state.employees.map((e) => (e.id === id ? next : e))
    const hasSchedule = this.state.schedules.some((s) => s.employeeId === id)
    const schedules =
      next.role !== 'admin' && !hasSchedule
        ? [...this.state.schedules, { employeeId: id, start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5] }]
        : this.state.schedules
    const dept = this.state.departments.find((d) => d.id === next.departmentId)?.name ?? '—'
    const pos = this.state.positions.find((p) => p.id === next.positionId)?.title ?? '—'
    this.commit({
      employees,
      schedules,
      log: this.logged(actorId, isNew ? 'Додавання' : 'Редагування', 'employees', next.fullName, `${dept}, ${pos}`),
    })
  }

  async deleteEmployee(actorId: number, id: number) {
    await sleep(150)
    const emp = this.employee(id)
    if (id === actorId) throw new Error('Не можна видалити самого себе')
    if (this.state.departments.some((d) => d.managerId === id)) throw new Error('Спершу призначте іншого керівника відділу')
    // Каскад, як зовнішні ключі ON DELETE CASCADE в БД.
    this.commit({
      employees: this.state.employees.filter((e) => e.id !== id),
      schedules: this.state.schedules.filter((s) => s.employeeId !== id),
      entries: this.state.entries.filter((e) => e.employeeId !== id),
      leaves: this.state.leaves.filter((l) => l.employeeId !== id),
      log: this.logged(actorId, 'Видалення', 'employees', emp.fullName, 'працівника видалено разом з його записами'),
    })
  }

  async saveDepartment(actorId: number, department: Department) {
    await sleep(150)
    department.validate()
    const isNew = department.id === 0
    const id = isNew ? nextId(this.state.departments) : department.id
    const next = department.clone(id)
    if (this.state.departments.some((d) => d.id !== id && d.name.toLowerCase() === next.name.toLowerCase())) {
      throw new ValidationError('name', 'Відділ з такою назвою вже існує')
    }
    if (next.managerId !== null && this.state.employees.find((e) => e.id === next.managerId)?.role !== 'manager') {
      throw new ValidationError('managerId', 'Керівником може бути лише працівник з роллю «Керівник»')
    }
    const manager = this.state.employees.find((e) => e.id === next.managerId)?.fullName ?? 'не призначено'
    this.commit({
      departments: isNew ? [...this.state.departments, next] : this.state.departments.map((d) => (d.id === id ? next : d)),
      log: this.logged(actorId, isNew ? 'Додавання' : 'Редагування', 'departments', next.name, `керівник: ${manager}`),
    })
  }

  async deleteDepartment(actorId: number, id: number) {
    await sleep(150)
    const dept = this.state.departments.find((d) => d.id === id)
    if (!dept) throw new Error('Відділ не знайдено')
    if (this.state.employees.some((e) => e.departmentId === id)) throw new Error('У відділі є працівники — спершу перенесіть їх')
    this.commit({
      departments: this.state.departments.filter((d) => d.id !== id),
      log: this.logged(actorId, 'Видалення', 'departments', dept.name, 'відділ видалено'),
    })
  }

  async savePosition(actorId: number, input: { id?: number; title: string }) {
    await sleep(150)
    const title = input.title.trim()
    if (title.length < 2) throw new ValidationError('title', 'Назва посади має містити щонайменше 2 символи')
    const isNew = input.id === undefined
    const id = input.id ?? nextId(this.state.positions)
    if (this.state.positions.some((p) => p.id !== id && p.title.toLowerCase() === title.toLowerCase())) {
      throw new ValidationError('title', 'Така посада вже існує')
    }
    const next: Position = { id, title }
    this.commit({
      positions: isNew ? [...this.state.positions, next] : this.state.positions.map((p) => (p.id === id ? next : p)),
      log: this.logged(actorId, isNew ? 'Додавання' : 'Редагування', 'departments', `Посада: ${title}`, isNew ? 'нова посада' : 'назву змінено'),
    })
  }

  async deletePosition(actorId: number, id: number) {
    await sleep(150)
    const pos = this.state.positions.find((p) => p.id === id)
    if (!pos) throw new Error('Посаду не знайдено')
    if (this.state.employees.some((e) => e.positionId === id)) throw new Error('Посаду обіймають працівники — спершу змініть їм посаду')
    this.commit({
      positions: this.state.positions.filter((p) => p.id !== id),
      log: this.logged(actorId, 'Видалення', 'departments', `Посада: ${pos.title}`, 'посаду видалено'),
    })
  }

  async saveSchedule(actorId: number, schedule: Schedule) {
    await sleep(150)
    const emp = this.employee(schedule.employeeId)
    if (!schedule.start) throw new ValidationError('start', 'Вкажіть початок')
    if (!schedule.end) throw new ValidationError('end', 'Вкажіть кінець')
    if (schedule.end <= schedule.start) throw new ValidationError('end', 'Кінець має бути пізніше за початок')
    if (schedule.days.length === 0) throw new ValidationError('days', 'Оберіть хоча б один день')
    const days = [...schedule.days].sort()
    const exists = this.state.schedules.some((s) => s.employeeId === emp.id)
    const next = { ...schedule, days }
    this.commit({
      schedules: exists ? this.state.schedules.map((s) => (s.employeeId === emp.id ? next : s)) : [...this.state.schedules, next],
      log: this.logged(actorId, 'Редагування', 'schedules', emp.fullName, `${schedule.start}–${schedule.end}`),
    })
  }

  async correctEntry(actorId: number, entry: TimeEntry, reason: string) {
    await sleep(150)
    const stored = this.state.entries.find((e) => e.id === entry.id)
    if (!stored) throw new Error('Запису не знайдено')
    const emp = this.employee(stored.employeeId)
    if (!reason.trim()) throw new ValidationError('reason', 'Вкажіть причину корекції')
    entry.validate()
    if (!entry.checkOut) throw new ValidationError('checkOut', 'Вкажіть час виходу')
    // Власна копія; працівник і день не змінюються, перерви лишаються з наявного запису.
    const next = new TimeEntry({
      id: stored.id,
      employeeId: stored.employeeId,
      checkIn: entry.checkIn,
      checkOut: entry.checkOut,
      breaks: stored.breaks,
    })
    // Перерахунок запізнення за графіком працівника.
    const start = this.state.schedules.find((s) => s.employeeId === emp.id)?.start ?? '09:00'
    next.isLate = next.checkIn.getHours() * 60 + next.checkIn.getMinutes() > minutesOf(start) + LATE_AFTER_MINUTES

    const change = [
      stored.checkIn.getTime() !== next.checkIn.getTime() && `прихід ${fmtTime(stored.checkIn)} → ${fmtTime(next.checkIn)}`,
      stored.checkOut && stored.checkOut.getTime() !== next.checkOut?.getTime() && `вихід ${fmtTime(stored.checkOut)} → ${fmtTime(entry.checkOut)}`,
    ]
      .filter(Boolean)
      .join(', ')
    this.commit({
      entries: this.replaceEntry(next),
      log: this.logged(
        actorId,
        'Корекція',
        'corrections',
        `${emp.fullName}, ${fmtDate(next.checkIn)}`,
        `${change || 'без змін часу'} (${reason.trim()})`,
      ),
    })
  }

  async resetDemo() {
    await sleep(100)
    this.commit(hydrate(buildSeed()))
  }
}
