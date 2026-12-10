import type pg from 'pg'

export type Db = pg.PoolClient

/**
 * Транзакція від імені користувача: app.user_id потрапляє в audit_log.changed_by (trg_audit).
 * actorId = null — дія системи (наприклад, автозакриття зміни).
 */
export async function withTx<T>(pool: pg.Pool, actorId: number | null, fn: (c: Db) => Promise<T>): Promise<T> {
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    if (actorId !== null) await c.query(`SELECT set_config('app.user_id', $1, true)`, [String(actorId)])
    const result = await fn(c)
    await c.query('COMMIT')
    return result
  } catch (e) {
    await c.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    c.release()
  }
}

/** Текст рядка журналу для екрана: тригер візьме його для першого рядка вказаної таблиці (див. fn_audit). */
export const auditNext = (c: Db, table: string, label: string, object: string, details: string) =>
  c.query(`SELECT set_config('app.audit_table', $1, true), set_config('app.audit_label', $2, true),
                  set_config('app.audit_object', $3, true), set_config('app.audit_details', $4, true)`, [table, label, object, details])
