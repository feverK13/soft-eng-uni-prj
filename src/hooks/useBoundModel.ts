import { useState } from 'react'
import { ValidationError } from '../models'

// Data binding «поле форми ↔ get/set моделі» (методичка ЛР2, PLAN).
// Форма тримає ОДИН екземпляр моделі (чернетку). Кожне введення йде через сеттер моделі; ValidationError
// показується під полем одразу. Правила валідації живуть лише в класах моделей.

type Model = { validate(): void }
type Field<T> = Extract<keyof T, string>

export type BindingOptions<T> = {
  /** Як перетворити текст з input на значення поля моделі (число, дата, null тощо). Без парсера значення передається як є. */
  parse?: { [K in Field<T>]?: (raw: string) => T[K] }
  /** Як показати значення поля в input. Без форматера — String(значення), null → ''. */
  format?: { [K in Field<T>]?: (value: T[K]) => string }
}

/**
 * Стан прив'язки: errors — повідомлення під полями; raw — текст, який ввів користувач у полі з помилкою
 * (модель при цьому зберігає старе коректне значення). Для поля без помилки raw порожній — текст береться з моделі.
 */
export type BindingState = { errors: Record<string, string>; raw: Record<string, string> }

export const emptyBinding: BindingState = { errors: {}, raw: {} }

// Спроба записати значення в модель через сеттер. Повертає текст помилки або null.
function apply<T extends Model>(model: T, options: BindingOptions<T>, field: string, value: unknown): string | null {
  try {
    const parser = (options.parse as Record<string, ((raw: string) => unknown) | undefined> | undefined)?.[field]
    const parsed = typeof value === 'string' && parser ? parser(value) : value
    ;(model as unknown as Record<string, unknown>)[field] = parsed
    return null
  } catch (e) {
    if (e instanceof ValidationError) return e.message
    throw e
  }
}

/** Показане в полі значення: введений текст (якщо поле з помилкою) або поточне значення моделі. */
export function bindGet<T extends Model>(model: T, options: BindingOptions<T>, state: BindingState, field: Field<T>): string {
  const typed = state.raw[field]
  if (state.errors[field] !== undefined && typed !== undefined) return typed
  const value = model[field]
  const format = (options.format as Record<string, ((v: unknown) => string) | undefined> | undefined)?.[field]
  if (format) return format(value)
  return value === null || value === undefined ? '' : String(value)
}

/** Записує значення в модель. Помилка запам'ятовується разом з введеним текстом; успіх очищає помилку цього поля. */
export function bindSet<T extends Model>(
  model: T,
  options: BindingOptions<T>,
  state: BindingState,
  field: Field<T>,
  value: unknown,
): BindingState {
  const errors = { ...state.errors }
  const raw = { ...state.raw }
  const message = apply(model, options, field, value)
  if (message !== null) {
    errors[field] = message
    if (typeof value === 'string') raw[field] = value
    return { errors, raw }
  }
  delete errors[field]
  delete raw[field]
  // Сеттер міг змінити сусіднє поле (dateFrom підсуває dateTo) або зробити коректним раніше відхилений ввід
  // (прихід після виходу, поки не змінили вихід): повторюємо відхилені вводи.
  for (const pending of Object.keys(raw)) {
    const retry = apply(model, options, pending, raw[pending])
    if (retry === null) {
      delete errors[pending]
      delete raw[pending]
    } else {
      errors[pending] = retry
    }
  }
  return { errors, raw }
}

/** Перевірка всієї моделі перед збереженням. ok=false, якщо є відхилені вводи або validate() кинув ValidationError. */
export function bindValidate<T extends Model>(model: T, state: BindingState): { state: BindingState; ok: boolean } {
  if (Object.keys(state.raw).length > 0) return { state, ok: false }
  try {
    model.validate()
    return { state, ok: true }
  } catch (e) {
    if (e instanceof ValidationError) {
      return { state: { errors: { ...state.errors, [e.field]: e.message }, raw: state.raw }, ok: false }
    }
    throw e
  }
}

export type BoundModel<T> = {
  /** Єдиний екземпляр моделі форми — джерело правди; його і передаємо в API. */
  model: T
  get(field: Field<T>): string
  set(field: Field<T>, value: string | T[Field<T>]): void
  error(field: Field<T>): string | undefined
  errors: Record<string, string>
  validate(): boolean
}

/**
 * Прив'язує форму до моделі. `init` викликається один раз: `() => new X(...)` для нового запису
 * або `() => existing.clone()` для редагування (оригінал не змінюється до «Зберегти»).
 */
export function useBoundModel<T extends Model>(init: () => T, options: BindingOptions<T> = {}): BoundModel<T> {
  const [model] = useState(init)
  const [state, setState] = useState(emptyBinding)

  return {
    model,
    errors: state.errors,
    get: (field) => bindGet(model, options, state, field),
    set: (field, value) => setState(bindSet(model, options, state, field, value)),
    error: (field) => state.errors[field],
    validate: () => {
      const result = bindValidate(model, state)
      setState(result.state)
      return result.ok
    },
  }
}
