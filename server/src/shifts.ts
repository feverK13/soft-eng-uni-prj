import type pg from 'pg'
import { fmtDate, fmtTime } from './dates.ts'
import { auditNext, withTx } from './tx.ts'

// Автозакриття забутих змін (D30): зміна, відкрита до 21:00 за часом підприємства, закривається о 21:00 того дня.
// Відкрита перерва закривається тим самим часом. У журнал пише «Система» (changed_by = NULL).

type Stale = { id: number; full_name: string; check_in: Date; close_at: Date }

/** Закриває прострочені зміни; повертає кількість закритих. */
export async function closeStaleShifts(pool: pg.Pool): Promise<number> {
  const { rows } = await pool.query<Stale>(
    `SELECT te.id, e.full_name, te.check_in,
            greatest(((te.check_in AT TIME ZONE fn_tz())::date + time '21:00') AT TIME ZONE fn_tz(),
                     te.check_in + interval '1 minute') AS close_at
       FROM time_entries te JOIN employees e ON e.id = te.employee_id
      WHERE te.check_out IS NULL
        AND now() >= ((te.check_in AT TIME ZONE fn_tz())::date + time '21:00') AT TIME ZONE fn_tz()
      ORDER BY te.id`,
  )
  let closed = 0
  for (const s of rows) {
    try {
      const done = await withTx(pool, null, async (c) => {
        const open = await c.query('SELECT 1 FROM time_entries WHERE id = $1 AND check_out IS NULL FOR UPDATE', [s.id])
        if (!open.rowCount) return false // уже закрито іншим запитом
        await c.query('UPDATE breaks SET ended_at = greatest($2::timestamptz, started_at + interval \'1 minute\') WHERE time_entry_id = $1 AND ended_at IS NULL', [s.id, s.close_at])
        await auditNext(c, 'time_entries', 'Автозакриття', `${s.full_name}, ${fmtDate(s.check_in)}`,
          `зміну не закрито — вихід автоматично о ${fmtTime(s.close_at)}`)
        await c.query('UPDATE time_entries SET check_out = $2 WHERE id = $1', [s.id, s.close_at])
        return true
      })
      if (done) closed++
    } catch (e) {
      console.error(`[автозакриття] зміну #${s.id} не закрито:`, e instanceof Error ? e.message : e)
    }
  }
  return closed
}
