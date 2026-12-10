import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

// Кореневий сертифікат Supabase (публічний): пулер видає ланцюг, якого немає в сховищі Node.
const CA_FILE = process.env.DB_SSL_CA ?? fileURLToPath(new URL('../certs/supabase-ca.crt', import.meta.url))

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
    ssl: { rejectUnauthorized: true, ...(existsSync(CA_FILE) ? { ca: readFileSync(CA_FILE, 'utf8') } : {}) }, // SSL обов'язковий, сертифікат перевіряється
    connectionTimeoutMillis: 15000,
  })
  pool.on('error', (e) => console.error('[db] помилка простого з’єднання:', e.message))
  return pool
}

/** Повідомлення помилки без можливих секретів (рядок підключення в текст не потрапляє, але для певності чистимо). */
export function safeMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/postgres(ql)?:\/\/[^\s]+/gi, 'postgresql://***')
}

// Типи, які pg за замовчуванням повертає незручно: date лишається рядком «РРРР-ММ-ДД» (без зсуву часових поясів),
// bigint і numeric — числами.
pg.types.setTypeParser(1082, (v) => v)
pg.types.setTypeParser(20, (v) => Number(v))
pg.types.setTypeParser(1700, (v) => Number(v))
