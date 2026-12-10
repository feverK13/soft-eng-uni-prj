import type { Role } from './enums'
import { ValidationError } from './ValidationError'

export interface EmployeeInit {
  id?: number
  fullName?: string
  role?: Role
  departmentId?: number
  positionId?: number
  hireDate?: string
  isActive?: boolean
}

/** Працівник. Поля приватні, доступ — через get/set із перевіркою значень. */
export class Employee {
  private _id: number
  private _fullName = ''
  private _role: Role = 'employee'
  private _departmentId = 1
  private _positionId = 1
  private _hireDate: string
  private _isActive = true

  constructor(init: EmployeeInit = {}) {
    this._id = init.id ?? 0
    this._hireDate = init.hireDate ?? new Date().toISOString().slice(0, 10)
    if (init.fullName !== undefined) this.fullName = init.fullName
    if (init.role !== undefined) this.role = init.role
    if (init.departmentId !== undefined) this.departmentId = init.departmentId
    if (init.positionId !== undefined) this.positionId = init.positionId
    if (init.isActive !== undefined) this.isActive = init.isActive
  }

  get id() {
    return this._id
  }

  get fullName() {
    return this._fullName
  }
  set fullName(value: string) {
    const v = value.trim().replace(/\s+/g, ' ')
    if (v.length < 3) throw new ValidationError('fullName', 'ПІБ має містити щонайменше 3 символи')
    if (v.length > 150) throw new ValidationError('fullName', 'ПІБ задовгий (максимум 150 символів)')
    this._fullName = v
  }

  get role() {
    return this._role
  }
  set role(value: Role) {
    this._role = value
  }

  get departmentId() {
    return this._departmentId
  }
  set departmentId(value: number) {
    if (!Number.isInteger(value) || value <= 0) throw new ValidationError('departmentId', 'Оберіть відділ')
    this._departmentId = value
  }

  get positionId() {
    return this._positionId
  }
  set positionId(value: number) {
    if (!Number.isInteger(value) || value <= 0) throw new ValidationError('positionId', 'Оберіть посаду')
    this._positionId = value
  }

  get hireDate() {
    return this._hireDate
  }
  set hireDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ValidationError('hireDate', 'Вкажіть дату прийому')
    this._hireDate = value
  }

  get isActive() {
    return this._isActive
  }
  set isActive(value: boolean) {
    this._isActive = value
  }

  /** Копія для чернетки форми. Необов'язковий id — для збереження нового запису з призначеним id. */
  clone(id = this._id) {
    return new Employee({
      id,
      fullName: this._fullName || undefined,
      role: this._role,
      departmentId: this._departmentId,
      positionId: this._positionId,
      hireDate: this._hireDate,
      isActive: this._isActive,
    })
  }

  /** Перевірка перед збереженням: обов'язкові поля мають бути заповнені. */
  validate() {
    if (!this._fullName) throw new ValidationError('fullName', 'Вкажіть ПІБ')
  }

  /** Плоский вигляд для передачі по WebSocket і збереження (ЛР3). */
  toJSON() {
    return {
      id: this._id,
      fullName: this._fullName,
      role: this._role,
      departmentId: this._departmentId,
      positionId: this._positionId,
      hireDate: this._hireDate,
      isActive: this._isActive,
    }
  }
}
