import { ValidationError } from './ValidationError'

export interface BreakPeriod {
  start: Date
  end: Date | null
}

export interface TimeEntryInit {
  id: number
  employeeId: number
  checkIn: Date
  checkOut?: Date | null
  breaks?: BreakPeriod[]
  isLate?: boolean
}

/** Одна робоча зміна: прихід, вихід і перерви. check_out = null означає «зміна відкрита». */
export class TimeEntry {
  private _id: number
  private _employeeId: number
  private _checkIn: Date
  private _checkOut: Date | null
  private _breaks: BreakPeriod[]
  private _isLate: boolean

  constructor(init: TimeEntryInit) {
    this._id = init.id
    this._employeeId = init.employeeId
    this._checkIn = init.checkIn
    this._checkOut = init.checkOut ?? null
    this._breaks = init.breaks ?? []
    this._isLate = init.isLate ?? false
  }

  get id() {
    return this._id
  }
  get employeeId() {
    return this._employeeId
  }

  get checkIn() {
    return this._checkIn
  }
  set checkIn(value: Date) {
    if (Number.isNaN(value.getTime())) throw new ValidationError('checkIn', 'Вкажіть час приходу')
    if (this._checkOut && value >= this._checkOut) {
      throw new ValidationError('checkIn', 'Прихід має бути раніше за вихід')
    }
    this._checkIn = value
  }

  get checkOut() {
    return this._checkOut
  }
  set checkOut(value: Date | null) {
    if (value !== null) {
      if (Number.isNaN(value.getTime())) throw new ValidationError('checkOut', 'Вкажіть час виходу')
      if (value <= this._checkIn) throw new ValidationError('checkOut', 'Вихід має бути пізніше за прихід')
    }
    this._checkOut = value
  }

  get breaks() {
    return this._breaks
  }
  get isLate() {
    return this._isLate
  }
  set isLate(value: boolean) {
    this._isLate = value
  }

  get isOpen() {
    return this._checkOut === null
  }
  get onBreak() {
    return this._breaks.some((b) => b.end === null)
  }

  /** Копія для чернетки форми (перерви копіюються, оригінал не змінюється). */
  clone() {
    return new TimeEntry({
      id: this._id,
      employeeId: this._employeeId,
      checkIn: this._checkIn,
      checkOut: this._checkOut,
      breaks: this._breaks.map((b) => ({ ...b })),
      isLate: this._isLate,
    })
  }

  /** Перевірка перед збереженням: прихід коректний і раніше за вихід. */
  validate() {
    if (Number.isNaN(this._checkIn.getTime())) throw new ValidationError('checkIn', 'Вкажіть час приходу')
    if (this._checkOut && (Number.isNaN(this._checkOut.getTime()) || this._checkOut <= this._checkIn)) {
      throw new ValidationError('checkOut', 'Вихід має бути пізніше за прихід')
    }
  }

  toJSON() {
    return {
      id: this._id,
      employeeId: this._employeeId,
      checkIn: this._checkIn.toISOString(),
      checkOut: this._checkOut ? this._checkOut.toISOString() : null,
      breaks: this._breaks.map((b) => ({ start: b.start.toISOString(), end: b.end ? b.end.toISOString() : null })),
      isLate: this._isLate,
    }
  }

  breakMinutes(now = new Date()) {
    return this._breaks.reduce((sum, b) => sum + ((b.end ?? now).getTime() - b.start.getTime()) / 60000, 0)
  }

  /** Відпрацьований час у хвилинах (без перерв). */
  workedMinutes(now = new Date()) {
    const end = this._checkOut ?? now
    return Math.max(0, (end.getTime() - this._checkIn.getTime()) / 60000 - this.breakMinutes(now))
  }
}
