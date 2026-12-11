import type pg from 'pg'
import type { AddressInfo } from 'node:net'
import { WebSocketServer, type WebSocket } from 'ws'
import { AppError, mapDbError } from './errors.ts'
import { handlers } from './handlers.ts'
import { log } from './logger.ts'
import { allowedOrigins, isAllowedOrigin } from './origin.ts'
import { envelope, isMessageType, parsePayload } from './schemas.ts'
import { closeStaleShifts } from './shifts.ts'

// WebSocket-сервер (D33): запит {type, requestId, payload} → відповідь {type, requestId, ok, payload|error};
// після кожної зміни всім підключеним клієнтам іде {type:'event', event:'changed'}.

export type RunningServer = { port: number; close: () => Promise<void> }

// Найбільша справжня команда клієнта займає сотні байтів; типова межа ws — 100 MiB.
export const MAX_PAYLOAD = 64 * 1024

export async function startServer(pool: pg.Pool, port: number): Promise<RunningServer> {
  const allowed = allowedOrigins(process.env.ALLOWED_ORIGINS)
  const wss = new WebSocketServer({
    port,
    maxPayload: MAX_PAYLOAD,
    verifyClient: ({ req }, done) => {
      const ok = isAllowedOrigin(req.headers.origin, allowed)
      if (!ok) log.warn(`відхилено з'єднання з Origin ${req.headers.origin}`)
      done(ok, 403)
    },
  })
  await new Promise<void>((resolve, reject) => {
    wss.once('listening', resolve)
    wss.once('error', reject)
  })
  let nextConn = 1

  const broadcast = (event: string) => {
    const msg = JSON.stringify({ type: 'event', event, payload: {} })
    let n = 0
    for (const client of wss.clients) {
      if (client.readyState === client.OPEN) {
        client.send(msg)
        n++
      }
    }
    log.push(event, n)
  }

  wss.on('connection', (ws: WebSocket, req) => {
    const conn = nextConn++
    log.info(`+ клієнт #${conn} підключився (${req.socket.remoteAddress ?? '?'}), активних: ${wss.clients.size}`)
    ws.on('close', () => log.info(`- клієнт #${conn} відключився, активних: ${wss.clients.size}`))
    ws.on('error', (e) => log.warn(`клієнт #${conn}: ${e.message}`))

    // snapshot.get приходить без userId: у журналі підставляємо останнього користувача цього з'єднання.
    const session: { userId?: unknown } = {}
    ws.on('message', (raw) => {
      void handleMessage(conn, ws, raw.toString(), session)
    })
  })

  async function handleMessage(conn: number, ws: WebSocket, text: string, session: { userId?: unknown }) {
    const started = performance.now()
    const send = (obj: unknown) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(obj))
    let type = '?'
    let requestId = ''
    let mutates = false
    try {
      let json: unknown
      try {
        json = JSON.parse(text)
      } catch {
        throw new AppError('BAD_REQUEST', 'Некоректний JSON')
      }
      const env = envelope.safeParse(json)
      if (!env.success) throw new AppError('BAD_REQUEST', 'Очікується {type, requestId, payload}')
      type = env.data.type
      requestId = env.data.requestId
      const sent = (env.data.payload as { userId?: unknown } | undefined)?.userId
      if (typeof sent === 'number') session.userId = sent
      log.request(conn, sent ?? session.userId, type, requestId, env.data.payload)
      if (!isMessageType(type)) throw new AppError('BAD_REQUEST', `Невідомий тип повідомлення: ${type}`)

      const payload = parsePayload(type, env.data.payload)
      const h = handlers[type]
      mutates = h.mutates
      // Реєстр типізований за type; для динамічного виклику звужуємо до спільного вигляду.
      const result = await (h.run as (ctx: { pool: pg.Pool }, p: unknown) => Promise<unknown>)({ pool }, payload)
      const ms = Math.round(performance.now() - started)
      send({ type, requestId, ok: true, payload: result ?? null })
      log.response(conn, session.userId, type, requestId, 'ok', ms, true)
      if (mutates) broadcast('changed')
    } catch (e) {
      const err = mapDbError(e)
      if (err.code === 'INTERNAL') log.error(`#${conn} ${type}: ${e instanceof Error ? e.message : String(e)}`)
      const ms = Math.round(performance.now() - started)
      send({ type, requestId, ok: false, error: { code: err.code, message: err.message, ...(err.field ? { field: err.field } : {}) } })
      log.response(conn, session.userId, type, requestId, err.code, ms, false, err.message)
    }
  }

  // Автозакриття забутих змін (D30): перевірка щохвилини й одразу при старті.
  const sweep = async () => {
    try {
      const n = await closeStaleShifts(pool)
      if (n > 0) {
        log.info(`автозакриття: закрито змін — ${n}`)
        broadcast('changed')
      }
    } catch (e) {
      log.error(`автозакриття: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  void sweep()
  const timer = setInterval(() => void sweep(), 60_000)

  return {
    port: (wss.address() as AddressInfo).port, // port = 0 → вільний порт (тести)
    close: async () => {
      clearInterval(timer)
      for (const c of wss.clients) c.terminate()
      await new Promise<void>((r) => wss.close(() => r()))
    },
  }
}
