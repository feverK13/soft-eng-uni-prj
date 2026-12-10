import { createPool, safeMessage } from './pool.ts'
import { migrate } from './migrate.ts'

// Повністю знищує об'єкти WorkTime у схемі public і застосовує міграції наново (разом із демо-даними).
// Інші об'єкти Supabase не чіпаємо.
const DROP_SQL = `
  DROP VIEW IF EXISTS v_timesheet;
  DROP FUNCTION IF EXISTS fn_department_report(int, date, date);
  DROP FUNCTION IF EXISTS fn_seed_demo();
  DROP TABLE IF EXISTS audit_log, breaks, time_entries, leave_requests, work_schedules, employees, positions, departments CASCADE;
  DROP FUNCTION IF EXISTS fn_single_open_entry(), fn_check_late(), fn_calc_duration(), fn_leave_overlap(), fn_audit();
  DROP FUNCTION IF EXISTS fn_workdays(date, date);
  DROP FUNCTION IF EXISTS fn_tz();
  DROP TYPE IF EXISTS leave_status, leave_type, user_role;
  DROP TABLE IF EXISTS schema_migrations;`

const pool = createPool(1)
pool
  .query(DROP_SQL)
  .then(() => migrate(pool))
  .then(() => console.log('БД перестворено'))
  .catch((e) => {
    console.error('Помилка скидання:', safeMessage(e))
    process.exitCode = 1
  })
  .finally(() => pool.end())
