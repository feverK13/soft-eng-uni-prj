import { describe, expect, it } from 'vitest'
import { fmtDate, fmtTime, workingDays } from '../src/dates.ts'
import { AppError, mapDbError } from '../src/errors.ts'

const db = (code: string, message: string, extra: Record<string, string> = {}) => Object.assign(new Error(message), { code, ...extra })

describe('mapDbError: помилки СУБД → протокол', () => {
  it('WT001 → CONFLICT без службового префікса', () => {
    const e = mapDbError(db('WT001', 'CONFLICT: зміна вже відкрита'))
    expect(e).toMatchObject({ code: 'CONFLICT', message: 'зміна вже відкрита' })
  })

  it('WT002 → OVERLAP у полі dateTo', () => {
    const e = mapDbError(db('WT002', 'CONFLICT: період перетинається з заявкою 01.01.2027 – 05.01.2027'))
    expect(e.code).toBe('OVERLAP')
    expect(e.field).toBe('dateTo')
  })

  it('WT003 → VALIDATION із полем checkOut', () => {
    expect(mapDbError(db('WT003', 'VALIDATION: вихід має бути пізніше за прихід', { column: 'check_out' }))).toMatchObject({
      code: 'VALIDATION',
      field: 'checkOut',
    })
  })

  it('WT004 → VALIDATION із полем to', () => {
    expect(mapDbError(db('WT004', 'VALIDATION: період не може перевищувати 1 рік')).field).toBe('to')
  })

  it('CHECK-обмеження → поле й текст форми', () => {
    expect(mapDbError(db('23514', 'x', { constraint: 'ck_employees_full_name' }))).toMatchObject({ code: 'VALIDATION', field: 'fullName' })
    expect(mapDbError(db('23514', 'x', { constraint: 'ck_leave_workday' })).field).toBe('dateTo')
  })

  it('UNIQUE: назва відділу — помилка поля, друга відкрита зміна — CONFLICT', () => {
    expect(mapDbError(db('23505', 'x', { constraint: 'departments_name_key' }))).toMatchObject({ code: 'VALIDATION', field: 'name' })
    expect(mapDbError(db('23505', 'x', { constraint: 'ux_entries_one_open' })).code).toBe('CONFLICT')
  })

  it('невідома помилка → INTERNAL без витоку подробиць', () => {
    const e = mapDbError(new Error('password authentication failed for user "postgres"'))
    expect(e.code).toBe('INTERNAL')
    expect(e.message).not.toContain('postgres')
  })

  it('AppError проходить без змін', () => {
    const a = new AppError('FORBIDDEN', 'нема прав')
    expect(mapDbError(a)).toBe(a)
  })
})

describe('dates: час підприємства', () => {
  it('workingDays рахує пн–пт', () => {
    expect(workingDays('2027-03-05', '2027-03-08')).toBe(2) // пт, сб, нд, пн
    expect(workingDays('2027-03-06', '2027-03-07')).toBe(0)
    expect(workingDays('2027-03-01', '2027-03-05')).toBe(5)
  })

  it('fmtDate/fmtTime — за Europe/Kyiv (UTC+2 узимку)', () => {
    const d = new Date('2026-12-10T19:00:00Z')
    expect(fmtDate(d)).toBe('10.12.2026')
    expect(fmtTime(d)).toBe('21:00')
  })

  it('21:00 за Києвом — це 18:00 UTC влітку', () => {
    expect(fmtTime(new Date('2026-07-10T18:00:00Z'))).toBe('21:00')
  })
})
