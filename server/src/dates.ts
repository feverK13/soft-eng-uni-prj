// Дата й час за часом підприємства (D34): у БД UTC, календарний день і години — Europe/Kyiv.
export const COMPANY_TZ = 'Europe/Kyiv'

const parts = (d: Date) => {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: COMPANY_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  return Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value])) as Record<string, string>
}

/** «ДД.ММ.РРРР» за часом підприємства. */
export function fmtDate(d: Date): string {
  const p = parts(d)
  return `${p.day}.${p.month}.${p.year}`
}

/** «ГГ:ХХ» за часом підприємства. */
export function fmtTime(d: Date): string {
  const p = parts(d)
  return `${p.hour}:${p.minute}`
}

/** «ДД.ММ.РРРР» з рядка ISO-дати «РРРР-ММ-ДД». */
export const fmtIsoDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

/** Кількість робочих днів (пн–пт) у періоді; те саме правило, що fn_workdays у БД. */
export function workingDays(from: string, to: string): number {
  const start = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))
  const end = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10))
  let n = 0
  for (let t = start; t <= end; t += 86400000) {
    const wd = new Date(t).getUTCDay()
    if (wd !== 0 && wd !== 6) n++
  }
  return n
}
