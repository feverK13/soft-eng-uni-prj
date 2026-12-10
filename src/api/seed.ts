import type { LeaveStatus, LeaveType, Position, Role } from '../models'
import { isoDate, pad, parseISODate } from '../lib/utils'
import type { LogCategory, Schedule } from './ApiClient'

// Плоский (серіалізований) вигляд даних: саме він лежить у localStorage (D28).
export type EmployeeDto = {
  id: number
  fullName: string
  role: Role
  departmentId: number
  positionId: number
  hireDate: string
  isActive: boolean
}
export type DepartmentDto = { id: number; name: string; managerId: number | null }
export type LeaveDto = {
  id: number
  employeeId: number
  type: LeaveType
  dateFrom: string
  dateTo: string
  status: LeaveStatus
  comment: string
  reviewedBy: number | null
  reviewComment: string
}
export type EntryDto = {
  id: number
  employeeId: number
  checkIn: string
  checkOut: string | null
  breaks: { start: string; end: string | null }[]
  isLate: boolean
}
export type LogDto = {
  id: number
  at: string
  actor: string
  action: string
  category: LogCategory
  object: string
  change: string
}
export type DbDto = {
  employees: EmployeeDto[]
  departments: DepartmentDto[]
  positions: Position[]
  schedules: Schedule[]
  entries: EntryDto[]
  leaves: LeaveDto[]
  log: LogDto[]
}

const addDays = (iso: string, n: number) => {
  const d = parseISODate(iso)
  d.setDate(d.getDate() + n)
  return isoDate(d)
}

// Одноденні заявки в демо-даних не мають припадати на вихідний (LeaveRequest.validate це заборонить).
const nextWorkday = (iso: string) => {
  const d = parseISODate(iso)
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1)
  return isoDate(d)
}

const emp = (id: number, fullName: string, role: Role, departmentId: number, positionId: number, hireDate: string): EmployeeDto => ({
  id,
  fullName,
  role,
  departmentId,
  positionId,
  hireDate,
  isActive: true,
})

const hm = (iso: string, minutes: number) => `${iso}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:00`

/** Початкові демо-дані. «Сьогодні» рахується від моменту створення бази. */
export function buildSeed(now = new Date()): DbDto {
  const today = isoDate(now)
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 1).getTime()
  const ago = (min: number) => new Date(Math.max(now.getTime() - min * 60000, startOfDay)).toISOString()

  const employees = [
    emp(1, 'Савчук Дмитро', 'admin', 1, 6, '2022-03-01'),
    emp(2, 'Остапенко Віктор', 'manager', 1, 5, '2021-06-14'),
    emp(3, 'Іваненко Тарас', 'employee', 1, 1, '2023-02-10'),
    emp(4, 'Петренко Оксана', 'manager', 2, 5, '2022-09-05'),
    emp(5, 'Коваль Андрій', 'employee', 1, 1, '2024-01-15'),
    emp(6, 'Мельник Ірина', 'employee', 1, 3, '2023-11-20'),
    emp(7, 'Бондар Наталія', 'employee', 1, 4, '2024-05-06'),
    emp(8, 'Гнатюк Василь', 'employee', 2, 2, '2023-07-31'),
    emp(9, 'Лисенко Марта', 'employee', 2, 2, '2025-03-17'),
  ]

  const leave = (
    id: number,
    employeeId: number,
    type: LeaveType,
    dateFrom: string,
    dateTo: string,
    status: LeaveStatus,
    comment = '',
    reviewComment = '',
  ): LeaveDto => ({
    id,
    employeeId,
    type,
    dateFrom,
    dateTo,
    status,
    comment,
    reviewedBy: status === 'pending' ? null : employees.find((e) => e.id === employeeId)?.departmentId === 2 ? 4 : 2,
    reviewComment,
  })

  const leaves: LeaveDto[] = [
    leave(1, 6, 'vacation', addDays(today, -2), addDays(today, 9), 'approved', 'Відпустка'),
    leave(2, 8, 'sick', addDays(today, -1), addDays(today, 1), 'approved', 'Застуда'),
    leave(3, 5, 'vacation', addDays(today, 12), addDays(today, 21), 'pending', 'Зимова відпустка'),
    leave(4, 7, 'timeoff', nextWorkday(addDays(today, 6)), nextWorkday(addDays(today, 6)), 'pending', 'Сімейні обставини'),
    leave(5, 3, 'vacation', addDays(today, -40), addDays(today, -34), 'approved', 'Відпустка'),
    leave(6, 3, 'timeoff', nextWorkday(addDays(today, -60)), nextWorkday(addDays(today, -60)), 'rejected', '', 'Дедлайн проєкту'),
    leave(7, 9, 'timeoff', nextWorkday(addDays(today, 8)), nextWorkday(addDays(today, 8)), 'pending'),
    leave(8, 2, 'vacation', addDays(today, 30), addDays(today, 40), 'pending', 'Літня відпустка'),
  ]

  const schedules: Schedule[] = employees
    .filter((e) => e.role !== 'admin')
    .map((e) => ({ employeeId: e.id, start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5] }))

  // Історія: робочі дні за останні ~75 діб (без днів затвердженої відсутності). Час виводиться з id і дня — стабільно.
  const entries: EntryDto[] = []
  let entryId = 1
  for (const e of employees.filter((x) => x.role !== 'admin')) {
    for (let back = 75; back >= 1; back--) {
      const iso = addDays(today, -back)
      const d = parseISODate(iso)
      if (d.getDay() === 0 || d.getDay() === 6) continue
      if (leaves.some((l) => l.employeeId === e.id && l.status === 'approved' && l.dateFrom <= iso && iso <= l.dateTo)) continue
      const day = d.getDate()
      const late = (day + e.id) % 6 === 0
      const inMin = late ? 555 + ((day + e.id) % 10) : 537 + ((day * 3 + e.id) % 7)
      const worked = 450 + ((day * 37 + e.id * 11) % 70)
      entries.push({
        id: entryId++,
        employeeId: e.id,
        checkIn: hm(iso, inMin),
        checkOut: hm(iso, inMin + worked + 45),
        breaks: [{ start: hm(iso, inMin + 240), end: hm(iso, inMin + 285) }],
        isLate: inMin >= 550,
      })
    }
  }

  // Сьогодні: частина людей уже на зміні, щоб «Відділ» мав що показати. Іваненко й Остапенко ще не приходили.
  entries.push(
    { id: entryId++, employeeId: 5, checkIn: ago(300), checkOut: null, breaks: [{ start: ago(12), end: null }], isLate: false },
    { id: entryId++, employeeId: 7, checkIn: ago(280), checkOut: null, breaks: [], isLate: true },
    { id: entryId++, employeeId: 4, checkIn: ago(320), checkOut: null, breaks: [], isLate: false },
    { id: entryId++, employeeId: 9, checkIn: ago(540), checkOut: ago(60), breaks: [{ start: ago(300), end: ago(270) }], isLate: false },
  )

  return {
    employees,
    departments: [
      { id: 1, name: 'Розробка', managerId: 2 },
      { id: 2, name: 'Якість', managerId: 4 },
    ],
    positions: [
      { id: 1, title: 'Розробник' },
      { id: 2, title: 'Тестувальник' },
      { id: 3, title: 'Аналітик' },
      { id: 4, title: 'Дизайнер' },
      { id: 5, title: 'Керівник відділу' },
      { id: 6, title: 'Системний адміністратор' },
    ],
    schedules,
    entries,
    leaves,
    log: [
      { id: 2, at: addDays(today, -4) + 'T09:45:00', actor: 'Савчук Дмитро', action: 'Додавання', category: 'employees', object: 'Лисенко Марта', change: 'Працівник, Якість' },
      { id: 1, at: addDays(today, -12) + 'T15:10:00', actor: 'Савчук Дмитро', action: 'Редагування', category: 'departments', object: 'Якість', change: 'керівник: Петренко Оксана' },
    ],
  }
}
