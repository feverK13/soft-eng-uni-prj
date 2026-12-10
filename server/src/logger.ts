// Читабельний журнал пакетів у консолі сервера (скріншоти для звіту ЛР3). Секрети сюди не потрапляють:
// payload — це команди клієнта, а рядок підключення до БД ніде не логуються.

const pad = (n: number, w = 2) => String(n).padStart(w, '0')

export function stamp(d = new Date()): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
}

/** Скорочений однорядковий вигляд payload. */
export function brief(value: unknown, max = 110): string {
  let s: string
  try {
    s = JSON.stringify(value) ?? ''
  } catch {
    s = String(value)
  }
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

const C = { reset: '\x1b[0m', dim: '\x1b[2m', green: '\x1b[32m', red: '\x1b[31m', cyan: '\x1b[36m', yellow: '\x1b[33m', magenta: '\x1b[35m' }
const color = process.stdout.isTTY ? C : { reset: '', dim: '', green: '', red: '', cyan: '', yellow: '', magenta: '' }

export const log = {
  info: (msg: string) => console.log(`${color.dim}${stamp()}${color.reset} ${msg}`),
  warn: (msg: string) => console.warn(`${color.dim}${stamp()}${color.reset} ${color.yellow}${msg}${color.reset}`),
  error: (msg: string) => console.error(`${color.dim}${stamp()}${color.reset} ${color.red}${msg}${color.reset}`),
  request: (conn: number, user: unknown, type: string, requestId: string, payload: unknown) =>
    console.log(
      `${color.dim}${stamp()}${color.reset} ${color.cyan}←${color.reset} #${conn} user=${user ?? '-'} ${type} req=${requestId.slice(0, 8)} ${brief(payload)}`,
    ),
  response: (conn: number, user: unknown, type: string, requestId: string, status: string, ms: number, ok: boolean, note = '') =>
    console.log(
      `${color.dim}${stamp()}${color.reset} ${ok ? color.green : color.red}→${color.reset} #${conn} user=${user ?? '-'} ${type} req=${requestId.slice(0, 8)} ${ok ? color.green : color.red}${status}${color.reset} ${ms}ms${note ? ` ${note}` : ''}`,
    ),
  push: (event: string, clients: number) =>
    console.log(`${color.dim}${stamp()}${color.reset} ${color.magenta}⇢${color.reset} push ${event} → ${clients} кл.`),
}
