export type ErrorCode = 'BAD_REQUEST' | 'VALIDATION' | 'CONFLICT' | 'OVERLAP' | 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL'

/** Помилка протоколу: код, текст для користувача й (для форм) назва поля. */
export class AppError extends Error {
  code: ErrorCode
  field?: string
  constructor(code: ErrorCode, message: string, field?: string) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.field = field
  }
}

type DbErrorLike = { code?: string; constraint?: string; column?: string; message: string }

const stripPrefix = (m: string) => m.replace(/^(CONFLICT|VALIDATION|OVERLAP):\s*/, '')

// Обмеження БД → поле форми й текст (ті самі формулювання, що в клієнтських моделях).
const CHECKS: Record<string, [field: string, message: string]> = {
  ck_leave_dates: ['dateTo', 'Дата завершення не може бути раніше за дату початку'],
  ck_leave_workday: ['dateTo', 'У період не потрапляє жодного робочого дня'],
  ck_leave_comment_len: ['comment', 'Коментар задовгий (максимум 300 символів)'],
  ck_employees_full_name: ['fullName', 'ПІБ має містити щонайменше 3 символи'],
  ck_departments_name: ['name', 'Назва відділу має містити щонайменше 2 символи'],
  ck_positions_title: ['title', 'Назва посади має містити щонайменше 2 символи'],
  ck_entries_out_after_in: ['checkOut', 'Вихід має бути пізніше за прихід'],
  ck_breaks_end_after_start: ['checkOut', 'Кінець перерви має бути пізніше за початок'],
  ck_schedules_time: ['end', 'Кінець має бути пізніше за початок'],
  ck_schedules_weekday: ['days', 'Оберіть хоча б один день'],
}

const UNIQUES: Record<string, [code: ErrorCode, field: string | undefined, message: string]> = {
  ux_entries_one_open: ['CONFLICT', undefined, 'зміна вже відкрита'],
  ux_breaks_one_open: ['CONFLICT', undefined, 'перерва вже триває'],
  departments_name_key: ['VALIDATION', 'name', 'Відділ з такою назвою вже існує'],
  positions_title_key: ['VALIDATION', 'title', 'Така посада вже існує'],
}

/** Перетворює помилку СУБД (тригер, CHECK, UNIQUE, FK) на помилку протоколу. */
export function mapDbError(e: unknown): AppError {
  if (e instanceof AppError) return e
  const d = e as DbErrorLike
  switch (d?.code) {
    case 'WT001':
      return new AppError('CONFLICT', stripPrefix(d.message))
    case 'WT002':
      return new AppError('OVERLAP', stripPrefix(d.message), 'dateTo')
    case 'WT003':
      return new AppError('VALIDATION', stripPrefix(d.message), d.column === 'check_out' ? 'checkOut' : undefined)
    case 'WT004':
      return new AppError('VALIDATION', stripPrefix(d.message), 'to')
    case '23514': {
      const hit = d.constraint ? CHECKS[d.constraint] : undefined
      return hit ? new AppError('VALIDATION', hit[1], hit[0]) : new AppError('VALIDATION', 'Значення не відповідає обмеженням БД')
    }
    case '23505': {
      const hit = d.constraint ? UNIQUES[d.constraint] : undefined
      return hit ? new AppError(hit[0], hit[2], hit[1]) : new AppError('CONFLICT', 'Такий запис уже існує')
    }
    case '23503':
      return new AppError('CONFLICT', 'Запис пов’язаний з іншими даними')
    default:
      return new AppError('INTERNAL', 'Внутрішня помилка сервера')
  }
}
