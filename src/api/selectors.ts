import { isoDate, parseISODate } from '../lib/utils'
import type { Snapshot } from './ApiClient'

// Похідні дані зі знімка: присутність сьогодні, звіт. Чисті функції без доступу до API.

export type Presence = 'working' | 'break' | 'absent' | 'vacation' | 'sick' | 'done'

export const NORM_MINUTES = 480

export const todayEntryOf = (s: Snapshot, employeeId: number, now: Date) => {
  const today = isoDate(now)
  const mine = s.entries.filter((e) => e.employeeId === employeeId && (e.isOpen || isoDate(e.checkIn) === today))
  return mine.find((e) => e.isOpen) ?? mine[0]
}

export function presenceOf(s: Snapshot, employeeId: number, now: Date): Presence {
  const today = isoDate(now)
  const leave = s.leaves.find((l) => l.employeeId === employeeId && l.status === 'approved' && l.covers(today))
  if (leave) return leave.type === 'sick' ? 'sick' : 'vacation'
  const entry = todayEntryOf(s, employeeId, now)
  if (!entry) return 'absent'
  if (!entry.isOpen) return 'done'
  return entry.onBreak ? 'break' : 'working'
}

export type ReportRow = { employeeId: number; name: string; minutes: number; norm: number; late: number; leaveDays: number; overtime: number }

const eachDay = (from: string, to: string, fn: (iso: string, weekday: number) => void) => {
  const end = parseISODate(to)
  for (const d = parseISODate(from); d <= end; d.setDate(d.getDate() + 1)) fn(isoDate(d), d.getDay())
}

/** Звіт по відділу за період (D3 перевіряє екран): години, норма, понаднормові (понад норму за зміну), запізнення, дні відсутності. */
export function buildReport(s: Snapshot, departmentId: number, from: string, to: string, now: Date): ReportRow[] {
  const lastDay = isoDate(now) < to ? isoDate(now) : to
  return s.employees
    .filter((e) => e.departmentId === departmentId && e.role !== 'admin')
    .map((e) => {
      const entries = s.entries.filter((x) => x.employeeId === e.id && isoDate(x.checkIn) >= from && isoDate(x.checkIn) <= to)
      let workdays = 0
      let leaveDays = 0
      eachDay(from, lastDay, (iso, wd) => {
        if (wd === 0 || wd === 6) return
        if (s.leaves.some((l) => l.employeeId === e.id && l.status === 'approved' && l.covers(iso))) leaveDays++
        else workdays++
      })
      return {
        employeeId: e.id,
        name: e.fullName,
        minutes: Math.round(entries.reduce((sum, x) => sum + x.workedMinutes(now), 0)),
        norm: workdays * NORM_MINUTES,
        overtime: Math.round(entries.reduce((sum, x) => sum + Math.max(0, x.workedMinutes(now) - NORM_MINUTES), 0)),
        late: entries.filter((x) => x.isLate).length,
        leaveDays,
      }
    })
}
