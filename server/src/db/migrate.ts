import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import type pg from 'pg'
import { createPool, safeMessage } from './pool.ts'

const DB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../db')

/** Застосовує db/*.sql за порядком імен; застосовані файли пропускає (таблиця schema_migrations). */
export async function migrate(pool: pg.Pool, log: (s: string) => void = console.log): Promise<string[]> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
    ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;`)
  const done = new Set((await pool.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name))
  const files = readdirSync(DB_DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort()
  const applied: string[] = []
  for (const file of files) {
    if (done.has(file)) {
      log(`  = ${file} (вже застосовано)`)
      continue
    }
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(readFileSync(path.join(DB_DIR, file), 'utf8'))
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file])
      await client.query('COMMIT')
      log(`  + ${file}`)
      applied.push(file)
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined)
      throw new Error(`${file}: ${safeMessage(e)}`)
    } finally {
      client.release()
    }
  }
  return applied
}

if (process.argv[1]?.endsWith("migrate.ts")) {
  const pool = createPool(1)
  migrate(pool)
    .then((a) => console.log(a.length ? `Міграції застосовано: ${a.length}` : 'Нових міграцій немає'))
    .catch((e) => {
      console.error('Помилка міграції:', safeMessage(e))
      process.exitCode = 1
    })
    .finally(() => pool.end())
}
