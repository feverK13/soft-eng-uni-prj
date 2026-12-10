import { isoDate, parseISODate } from '../lib/utils'
import type { LeaveStatus, LeaveType } from './enums'
import { ValidationError } from './ValidationError'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export interface LeaveInit {
  id?: number
  employeeId: number
  type?: LeaveType
  dateFrom?: string
  dateTo?: string
  status?: LeaveStatus
  comment?: string
  reviewedBy?: number | null
  reviewComment?: string
}

/** Заявка на відсутність (відпустка / лікарняний / відгул). */
export class LeaveRequest {
  private _id: number
  private _employeeId: number
  private _type: LeaveType = 'vacation'
  private _dateFrom: string
  private _dateTo: string
  private _status: LeaveStatus = 'pending'
  private _comment = ''
  private _reviewedBy: number | null = null
  private _reviewComment = ''

  constructor(init: LeaveInit) {
    const today = isoDate(new Date())
    this._id = init.id ?? 0
    this._employeeId = init.employeeId
    this._dateFrom = init.dateFrom ?? today
    this._dateTo = init.dateTo ?? this._dateFrom
    if (init.type) this._type = init.type
    if (init.status) this._status = init.status
    this._comment = init.comment ?? ''
    this._reviewedBy = init.reviewedBy ?? null
    this._reviewComment = init.reviewComment ?? ''
  }

  get id() {
    return this._id
  }
  get employeeId() {
    return this._employeeId
  }

  get type() {
    return this._type
  }
  set type(value: LeaveType) {
    this._type = value
  }

  get dateFrom() {
    return this._dateFrom
  }
  set dateFrom(value: string) {
    if (!DATE_RE.test(value)) throw new ValidationError('dateFrom', 'Вкажіть дату початку')
    this._dateFrom = value
    // якщо початок пересунули за кінець — кінець підтягується автоматично
    if (this._dateTo < value) this._dateTo = value
  }

  get dateTo() {
    return this._dateTo
  }
  set dateTo(value: string) {
    if (!DATE_RE.test(value)) throw new ValidationError('dateTo', 'Вкажіть дату завершення')
    if (value < this._dateFrom) {
      throw new ValidationError('dateTo', 'Дата завершення не може бути раніше за дату початку')
    }
    this._dateTo = value
  }

  get status() {
    return this._status
  }
  set status(value: LeaveStatus) {
    this._status = value
  }

  get comment() {
    return this._comment
  }
  set comment(value: string) {
    if (value.length > 300) throw new ValidationError('comment', 'Коментар задовгий (максимум 300 символів)')
    this._comment = value
  }

  get reviewedBy() {
    return this._reviewedBy
  }
  set reviewedBy(value: number | null) {
    this._reviewedBy = value
  }

  get reviewComment() {
    return this._reviewComment
  }
  set reviewComment(value: string) {
    this._reviewComment = value
  }

  /** Кількість робочих днів (пн–пт) у періоді. */
  get workingDays() {
    let count = 0
    const end = parseISODate(this._dateTo)
    for (const d = parseISODate(this._dateFrom); d <= end; d.setDate(d.getDate() + 1)) {
      const wd = d.getDay()
      if (wd !== 0 && wd !== 6) count++
    }
    return count
  }

  covers(date: string) {
    return this._dateFrom <= date && date <= this._dateTo
  }

  /** Копія для чернетки форми; необов'язковий id — для збереження нової заявки з призначеним id. */
  clone(id = this._id) {
    return new LeaveRequest({ ...this.toJSON(), id })
  }

  /** Перевірка перед збереженням: усі поля мають бути коректні разом. */
  validate() {
    if (!DATE_RE.test(this._dateFrom)) throw new ValidationError('dateFrom', 'Вкажіть дату початку')
    if (!DATE_RE.test(this._dateTo)) throw new ValidationError('dateTo', 'Вкажіть дату завершення')
    if (this._dateTo < this._dateFrom) {
      throw new ValidationError('dateTo', 'Дата завершення не може бути раніше за дату початку')
    }
    if (this.workingDays === 0) throw new ValidationError('dateTo', 'У період не потрапляє жодного робочого дня')
    if (this._comment.length > 300) throw new ValidationError('comment', 'Коментар задовгий (максимум 300 символів)')
  }

  toJSON() {
    return {
      id: this._id,
      employeeId: this._employeeId,
      type: this._type,
      dateFrom: this._dateFrom,
      dateTo: this._dateTo,
      status: this._status,
      comment: this._comment,
      reviewedBy: this._reviewedBy,
      reviewComment: this._reviewComment,
    }
  }
}
