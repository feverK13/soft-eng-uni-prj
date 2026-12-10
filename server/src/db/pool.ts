import pg from 'pg'

// Підключення до PostgreSQL (Supabase, Session pooler). Рядок береться лише з DATABASE_URL і ніколи не друкується.
export function createPool(max = 5): pg.Pool {
  const raw = process.env.DATABASE_URL
  if (!raw) {
    throw new Error('DATABASE_URL не задано: створіть server/.env за зразком server/.env.example')
  }
  const url = new URL(raw)
  url.searchParams.delete('sslmode') // SSL налаштовуємо явно нижче
  const pool = new pg.Pool({
    connectionString: url.toString(),
    max,
    ssl: { rejectUnauthorized: true }, // SSL обов'язковий, сертифікат перевіряється
    connectionTimeoutMillis: 15000,
  })
  // Усе в UTC (D34); календарний день підприємства рахує БД через fn_tz().
  pool.on('connect', (client) => {
    client.query("SET TIME ZONE 'UTC'").catch(() => undefined)
  })
  pool.on('error', (e) => console.error('[db] помилка простого з’єднання:', e.message))
  return pool
}

/** Повідомлення помилки без можливих секретів (рядок підключення в текст не потрапляє, але для певності чистимо). */
export function safeMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/postgres(ql)?:\/\/[^\s]+/gi, 'postgresql://***')
}
