import { z } from 'zod'
import { AppError } from './errors.ts'
import { workingDays } from './dates.ts'

// Схеми payload кожного повідомлення (zod). Тексти помилок збігаються з клієнтськими моделями.

const id = z.number().int().positive()
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const isoDateTime = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Вкажіть коректний час')

/** Усі команди, крім snapshot.get і demo.reset, несуть userId — хто виконує. */
const withUser = <T extends z.ZodRawShape>(shape: T) => z.object({ userId: id, ...shape })

const role = z.enum(['employee', 'manager', 'admin'])

export const leaveInput = z
  .object({
    employeeId: id,
    type: z.enum(['vacation', 'sick', 'timeoff']),
    dateFrom: z.string().regex(DATE, 'Вкажіть дату початку'),
    dateTo: z.string().regex(DATE, 'Вкажіть дату завершення'),
    comment: z.string().max(300, 'Коментар задовгий (максимум 300 символів)').default(''),
  })
  .superRefine((v, ctx) => {
    if (!DATE.test(v.dateFrom) || !DATE.test(v.dateTo)) return
    if (v.dateTo < v.dateFrom) {
      ctx.addIssue({ code: 'custom', path: ['dateTo'], message: 'Дата завершення не може бути раніше за дату початку' })
    } else if (workingDays(v.dateFrom, v.dateTo) === 0) {
      ctx.addIssue({ code: 'custom', path: ['dateTo'], message: 'У період не потрапляє жодного робочого дня' })
    }
  })

const employeeInput = z.object({
  id: z.number().int().min(0),
  fullName: z.string().trim().min(1, 'Вкажіть ПІБ').min(3, 'ПІБ має містити щонайменше 3 символи').max(150, 'ПІБ задовгий (максимум 150 символів)'),
  role,
  departmentId: z.number().int().positive('Оберіть відділ'),
  positionId: z.number().int().positive('Оберіть посаду'),
  hireDate: z.string().regex(DATE, 'Вкажіть дату прийому'),
  isActive: z.boolean(),
})

const departmentInput = z.object({
  id: z.number().int().min(0),
  name: z.string().trim().min(2, 'Назва відділу має містити щонайменше 2 символи').max(100, 'Назва задовга (максимум 100 символів)'),
  managerId: id.nullable(),
})

export const schemas = {
  'snapshot.get': z.object({}),
  'demo.reset': z.object({}),
  'time.checkIn': withUser({}),
  'time.toggleBreak': withUser({}),
  'time.checkOut': withUser({}),
  'leave.submit': withUser({ leave: leaveInput }),
  'leave.decide': withUser({
    id,
    status: z.enum(['approved', 'rejected']),
    reviewComment: z.string().trim().max(300, 'Коментар задовгий (максимум 300 символів)').default(''),
  }),
  'employee.save': withUser({ employee: employeeInput }),
  'employee.delete': withUser({ id }),
  'department.save': withUser({ department: departmentInput }),
  'department.delete': withUser({ id }),
  'position.save': withUser({
    id: id.optional(),
    title: z.string().trim().min(2, 'Назва посади має містити щонайменше 2 символи').max(100, 'Назва посади задовга (максимум 100 символів)'),
  }),
  'position.delete': withUser({ id }),
  'schedule.save': withUser({
    employeeId: id,
    start: z.string().regex(TIME, 'Вкажіть початок'),
    end: z.string().regex(TIME, 'Вкажіть кінець'),
    days: z.array(z.number().int().min(1).max(7)).min(1, 'Оберіть хоча б один день'),
  }),
  'entry.correct': withUser({
    entry: z.object({ id, checkIn: isoDateTime, checkOut: isoDateTime.nullable() }),
    reason: z.string().trim().min(1, 'Вкажіть причину корекції').max(300, 'Причина задовга (максимум 300 символів)'),
  }),
  'report.department': withUser({
    departmentId: id,
    from: z.string().regex(DATE, 'Вкажіть початок періоду'),
    to: z.string().regex(DATE, 'Вкажіть кінець періоду'),
  }),
} as const

export type MessageType = keyof typeof schemas
export type Payload<T extends MessageType> = z.infer<(typeof schemas)[T]>

export const isMessageType = (t: string): t is MessageType => Object.hasOwn(schemas, t)

/** Валідує payload; структурна помилка → BAD_REQUEST, порушення правила поля → VALIDATION із назвою поля. */
export function parsePayload<T extends MessageType>(type: T, payload: unknown): Payload<T> {
  const r = schemas[type].safeParse(payload ?? {})
  if (r.success) return r.data as Payload<T>
  const issue = r.error.issues[0]
  const path = issue?.path ?? []
  const field = path.length > 0 ? String(path[path.length - 1]) : undefined
  const structural = issue?.code === 'invalid_type' || issue?.code === 'invalid_value' || issue?.code === 'unrecognized_keys' || path[0] === 'userId'
  if (structural && issue?.code !== 'custom') {
    // Помилка типу в полі форми (наприклад, відсутній відділ) показується користувачу як помилка поля.
    const formFields = ['departmentId', 'positionId', 'hireDate', 'dateFrom', 'dateTo', 'start', 'end', 'from', 'to']
    if (field && formFields.includes(field) && issue?.code === 'invalid_type') {
      return fail('VALIDATION', 'Заповніть поле', field)
    }
    return fail('BAD_REQUEST', `Некоректний запит: ${path.join('.') || 'payload'}`)
  }
  return fail('VALIDATION', issue?.message ?? 'Некоректні дані', field)
}

const fail = (code: 'VALIDATION' | 'BAD_REQUEST', message: string, field?: string): never => {
  throw new AppError(code, message, field)
}

export const envelope = z.object({
  type: z.string().min(1),
  requestId: z.string().min(1).max(100),
  payload: z.unknown().optional(),
})
