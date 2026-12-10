import { ValidationError } from './ValidationError'

export class Department {
  private _id: number
  private _name = ''
  private _managerId: number | null

  // Порожня назва дозволена лише для чернетки форми; validate() не пропустить її до збереження.
  constructor(id: number, name = '', managerId: number | null = null) {
    this._id = id
    this._managerId = managerId
    if (name !== '') this.name = name
  }

  get id() {
    return this._id
  }

  get name() {
    return this._name
  }
  set name(value: string) {
    const v = value.trim()
    if (v.length < 2) throw new ValidationError('name', 'Назва відділу має містити щонайменше 2 символи')
    if (v.length > 100) throw new ValidationError('name', 'Назва задовга (максимум 100 символів)')
    this._name = v
  }

  get managerId() {
    return this._managerId
  }
  set managerId(value: number | null) {
    this._managerId = value
  }

  /** Копія для чернетки форми; необов'язковий id — для збереження нового запису з призначеним id. */
  clone(id = this._id) {
    return new Department(id, this._name, this._managerId)
  }

  validate() {
    if (this._name.length < 2) throw new ValidationError('name', 'Назва відділу має містити щонайменше 2 символи')
  }

  toJSON() {
    return { id: this._id, name: this._name, managerId: this._managerId }
  }
}

export interface Position {
  id: number
  title: string
}
