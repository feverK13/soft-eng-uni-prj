import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type pg from 'pg'
import { WebSocket } from 'ws'
import { allowedOrigins, isAllowedOrigin } from '../src/origin.ts'
import { MAX_PAYLOAD, startServer, type RunningServer } from '../src/server.ts'

describe('перевірка Origin', () => {
  const byDefault = allowedOrigins(undefined)

  it('за замовчуванням дозволяє клієнт на цьому комп’ютері з будь-яким портом', () => {
    expect(isAllowedOrigin('http://localhost:5173', byDefault)).toBe(true)
    expect(isAllowedOrigin('http://127.0.0.1:8088', byDefault)).toBe(true)
  })

  it('за замовчуванням відхиляє чужі сайти, зокрема схожі на localhost', () => {
    expect(isAllowedOrigin('https://evil.example', byDefault)).toBe(false)
    expect(isAllowedOrigin('http://localhost.evil.example', byDefault)).toBe(false)
    expect(isAllowedOrigin('null', byDefault)).toBe(false)
  })

  it('без Origin (не браузер: тести, скрипти) пропускає', () => {
    expect(isAllowedOrigin(undefined, byDefault)).toBe(true)
  })

  it('ALLOWED_ORIGINS замінює типовий список', () => {
    const list = allowedOrigins(' https://work.example , https://hr.example/ ')
    expect(isAllowedOrigin('https://work.example', list)).toBe(true)
    expect(isAllowedOrigin('https://hr.example', list)).toBe(true)
    expect(isAllowedOrigin('http://localhost:5173', list)).toBe(false)
  })
})

describe('захист WebSocket-сервера', () => {
  let server: RunningServer
  // БД тут не потрібна: перевіряється лише з'єднання та розмір повідомлення.
  const pool = { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as pg.Pool

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    server = await startServer(pool, 0)
  })
  afterAll(async () => {
    await server.close()
    vi.restoreAllMocks()
  })

  const connect = (origin: string) => new WebSocket(`ws://localhost:${server.port}`, { origin })

  it('чужому Origin відмовляє з кодом 403', async () => {
    const ws = connect('https://evil.example')
    const status = await new Promise<number>((resolve, reject) => {
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0))
      ws.on('open', () => reject(new Error('з’єднання не мало відкритися')))
      ws.on('error', () => undefined)
    })
    expect(status).toBe(403)
    ws.terminate()
  })

  it('на завелике повідомлення закриває з’єднання кодом 1009', async () => {
    const ws = connect('http://localhost:5173')
    await new Promise((resolve) => ws.on('open', resolve))
    const code = new Promise<number>((resolve) => ws.on('close', resolve))
    ws.send('x'.repeat(MAX_PAYLOAD + 1))
    expect(await code).toBe(1009)
  })
})
