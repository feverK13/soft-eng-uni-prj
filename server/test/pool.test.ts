import { describe, expect, it } from 'vitest'
import { sslConfig } from '../src/pool.ts'

const url = (host: string, query = '') => new URL(`postgresql://postgres:secret@${host}:5432/worktime${query}`)

describe('SSL підключення до БД', () => {
  it('за замовчуванням SSL увімкнено з перевіркою сертифіката, навіть для localhost', () => {
    expect(sslConfig(url('db.example.com'))).toMatchObject({ rejectUnauthorized: true })
    expect(sslConfig(url('localhost'))).toMatchObject({ rejectUnauthorized: true })
    expect(sslConfig(url('db.example.com', '?sslmode=require'))).toMatchObject({ rejectUnauthorized: true })
  })

  it('sslmode=disable вимикає SSL для БД на цьому комп’ютері', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      expect(sslConfig(url(host, '?sslmode=disable'))).toBe(false)
    }
  })

  it('sslmode=disable для віддаленого хоста — помилка без пароля в тексті', () => {
    expect(() => sslConfig(url('db.example.com', '?sslmode=disable'))).toThrow(/db\.example\.com/)
    expect(() => sslConfig(url('db.example.com', '?sslmode=disable'))).not.toThrow(/secret/)
  })
})
