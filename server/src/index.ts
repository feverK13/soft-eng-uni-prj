import { createPool, safeMessage } from './pool.ts'
import { migrate } from './migrate.ts'
import { startServer } from './server.ts'
import { log } from './logger.ts'

// Консольний сервер WorkTime (ЛР3): WebSocket ↔ PostgreSQL (Supabase).
async function main() {
  const pool = createPool(5)
  const { rows } = await pool.query<{ now: Date }>('SELECT now()')
  log.info(`БД підключено, час сервера БД: ${rows[0]?.now.toISOString()}`)
  const applied = await migrate(pool, () => undefined)
  if (applied.length) log.info(`застосовано міграцій: ${applied.length}`)

  const port = Number(process.env.PORT ?? 8080)
  const server = await startServer(pool, port)
  log.info(`WebSocket-сервер слухає ws://localhost:${server.port}`)

  const stop = async () => {
    log.info('зупинка…')
    await server.close()
    await pool.end()
    process.exit(0)
  }
  process.on('SIGINT', () => void stop())
  process.on('SIGTERM', () => void stop())
}

main().catch((e) => {
  log.error(`не вдалося запустити сервер: ${safeMessage(e)}`)
  process.exit(1)
})
