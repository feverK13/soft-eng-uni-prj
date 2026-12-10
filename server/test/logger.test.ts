import { afterEach, describe, expect, it, vi } from 'vitest'
import { log } from '../src/logger.ts'

const capture = () => {
  const lines: string[] = []
  vi.spyOn(console, 'log').mockImplementation((s: string) => void lines.push(s))
  return lines
}

afterEach(() => vi.restoreAllMocks())

describe('журнал пакетів: час, user, type, requestId, статус, тривалість', () => {
  it('рядок запиту містить час, з’єднання, userId, type і requestId', () => {
    const lines = capture()
    log.request(2, 3, 'time.checkIn', 'abcdef123456', { userId: 3 })
    expect(lines[0]).toMatch(/^\d{2}:\d{2}:\d{2}\.\d{3} ← #2 user=3 time\.checkIn req=abcdef12 /)
  })

  it('рядок відповіді містить userId, статус і тривалість', () => {
    const lines = capture()
    log.response(2, 3, 'time.checkIn', 'abcdef123456', 'CONFLICT', 271, false, 'зміна вже відкрита')
    expect(lines[0]).toMatch(/^\d{2}:\d{2}:\d{2}\.\d{3} → #2 user=3 time\.checkIn req=abcdef12 CONFLICT 271ms зміна вже відкрита$/)
  })

  it('без користувача пишеться «-»', () => {
    const lines = capture()
    log.response(1, undefined, 'snapshot.get', 'r1', 'ok', 5, true)
    expect(lines[0]).toContain('user=- snapshot.get req=r1 ok 5ms')
  })
})
