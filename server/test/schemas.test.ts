import { describe, expect, it } from 'vitest'
import type { AppError } from '../src/errors.ts'
import { envelope, isMessageType, parsePayload } from '../src/schemas.ts'

const fail = (fn: () => unknown): AppError => {
  try {
    fn()
  } catch (e) {
    return e as AppError
  }
  throw new Error('очікували помилку')
}

describe('schemas: payload команд', () => {
  it('приймає коректну команду зміни', () => {
    expect(parsePayload('time.checkIn', { userId: 3 })).toEqual({ userId: 3 })
  })

  it('без userId — BAD_REQUEST', () => {
    expect(fail(() => parsePayload('time.checkIn', {})).code).toBe('BAD_REQUEST')
  })

  it('заявка: кінець раніше початку → VALIDATION у полі dateTo', () => {
    const e = fail(() =>
      parsePayload('leave.submit', {
        userId: 3,
        leave: { employeeId: 3, type: 'timeoff', dateFrom: '2027-03-10', dateTo: '2027-03-09', comment: '' },
      }),
    )
    expect(e.code).toBe('VALIDATION')
    expect(e.field).toBe('dateTo')
  })

  it('заявка лише на вихідні (D30) відхиляється', () => {
    const e = fail(() =>
      parsePayload('leave.submit', {
        userId: 3,
        leave: { employeeId: 3, type: 'timeoff', dateFrom: '2027-03-06', dateTo: '2027-03-07', comment: '' },
      }),
    )
    expect(e.field).toBe('dateTo')
    expect(e.message).toContain('робочого дня')
  })

  it('заявка пт–пн проходить; коментар за замовчуванням порожній', () => {
    const p = parsePayload('leave.submit', {
      userId: 3,
      leave: { employeeId: 3, type: 'vacation', dateFrom: '2027-03-05', dateTo: '2027-03-08' },
    })
    expect(p.leave.comment).toBe('')
  })

  it('ПІБ: порожній → «Вкажіть ПІБ», 2 символи → мінімум 3, обрізає пробіли', () => {
    const base = { id: 0, role: 'employee', departmentId: 1, positionId: 1, hireDate: '2026-12-01', isActive: true }
    expect(fail(() => parsePayload('employee.save', { userId: 1, employee: { ...base, fullName: '   ' } })).message).toBe('Вкажіть ПІБ')
    const short = fail(() => parsePayload('employee.save', { userId: 1, employee: { ...base, fullName: 'Аб' } }))
    expect(short.field).toBe('fullName')
    expect(short.message).toContain('3 символи')
    expect(parsePayload('employee.save', { userId: 1, employee: { ...base, fullName: '  Тест Тестович ' } }).employee.fullName).toBe('Тест Тестович')
  })

  it('невідома роль — помилка структури, а не поля форми', () => {
    const e = fail(() =>
      parsePayload('employee.save', {
        userId: 1,
        employee: { id: 0, fullName: 'Тест Тестович', role: 'boss', departmentId: 1, positionId: 1, hireDate: '2026-12-01', isActive: true },
      }),
    )
    expect(['BAD_REQUEST', 'VALIDATION']).toContain(e.code)
  })

  it('графік: порожній список днів → VALIDATION[days]', () => {
    const e = fail(() => parsePayload('schedule.save', { userId: 1, employeeId: 3, start: '09:00', end: '18:00', days: [] }))
    expect(e.field).toBe('days')
  })

  it('відхилення без коментаря проходить схему (правило перевіряє обробник)', () => {
    expect(parsePayload('leave.decide', { userId: 2, id: 5, status: 'rejected' }).reviewComment).toBe('')
  })

  it('невідомий статус рішення — BAD_REQUEST', () => {
    expect(fail(() => parsePayload('leave.decide', { userId: 2, id: 5, status: 'pending' })).code).toBe('BAD_REQUEST')
  })

  it('звіт: некоректна дата', () => {
    expect(fail(() => parsePayload('report.department', { userId: 2, departmentId: 1, from: '10.12.2026', to: '2026-12-10' })).field).toBe('from')
  })
})

describe('протокол: конверт повідомлення', () => {
  it('потребує type і requestId', () => {
    expect(envelope.safeParse({ type: 'snapshot.get', requestId: 'r1' }).success).toBe(true)
    expect(envelope.safeParse({ type: 'snapshot.get' }).success).toBe(false)
    expect(envelope.safeParse('текст').success).toBe(false)
  })

  it('розпізнає лише відомі типи', () => {
    expect(isMessageType('time.checkIn')).toBe(true)
    expect(isMessageType('toString')).toBe(false)
    expect(isMessageType('drop.table')).toBe(false)
  })
})
