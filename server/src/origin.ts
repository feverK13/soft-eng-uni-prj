// Браузер дозволяє будь-якому сайту відкрити WebSocket на будь-яку адресу, тож Origin перевіряє сам сервер.
// Це захист лише від чужих сторінок у браузері: клієнт поза браузером може надіслати будь-який Origin або жодного.

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

/** Список із ALLOWED_ORIGINS (через кому); порожній — дозволено лише сторінки з цього комп'ютера. */
export function allowedOrigins(env: string | undefined): string[] {
  return (env ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean)
}

export function isAllowedOrigin(origin: string | undefined, allowed: string[]): boolean {
  if (origin === undefined) return true
  return allowed.length ? allowed.includes(origin) : LOCAL_ORIGIN.test(origin)
}
