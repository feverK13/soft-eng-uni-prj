/** Помилка, яку кидають set-методи моделей, коли значення некоректне. */
export class ValidationError extends Error {
  field: string

  constructor(field: string, message: string) {
    super(message)
    this.name = 'ValidationError'
    this.field = field
  }
}
