-- WorkTime: 5 тригерів за ЛР1 (табл. 3). Коди помилок SQLSTATE (клас WT):
--   WT001 CONFLICT   WT002 OVERLAP   WT003 VALIDATION   WT004 VALIDATION (звіт)

-- ── trg_single_open_entry: друга відкрита зміна заборонена ─────────────────
CREATE FUNCTION fn_single_open_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.check_out IS NULL AND EXISTS (
    SELECT 1 FROM time_entries WHERE employee_id = NEW.employee_id AND check_out IS NULL
  ) THEN
    RAISE EXCEPTION 'CONFLICT: зміна вже відкрита' USING ERRCODE = 'WT001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_single_open_entry
  BEFORE INSERT ON time_entries
  FOR EACH ROW EXECUTE FUNCTION fn_single_open_entry();

-- ── trg_check_late: is_late за графіком дня тижня (допуск 10 хв) ──────────
CREATE FUNCTION fn_check_late() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_local timestamp := NEW.check_in AT TIME ZONE fn_tz();
  v_start time;
BEGIN
  SELECT start_time INTO v_start FROM work_schedules
   WHERE employee_id = NEW.employee_id AND weekday = extract(isodow FROM v_local);
  NEW.is_late := v_start IS NOT NULL AND date_trunc('minute', v_local)::time > v_start + interval '10 minutes';
  RETURN NEW;
END $$;

CREATE TRIGGER trg_check_late
  BEFORE INSERT OR UPDATE OF check_in ON time_entries
  FOR EACH ROW EXECUTE FUNCTION fn_check_late();

-- ── trg_calc_duration: check_out > check_in, duration_min без перерв ───────
CREATE FUNCTION fn_calc_duration() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.check_out IS NULL THEN
    NEW.duration_min := NULL;
    RETURN NEW;
  END IF;
  IF NEW.check_out <= NEW.check_in THEN
    RAISE EXCEPTION 'VALIDATION: вихід має бути пізніше за прихід' USING ERRCODE = 'WT003', COLUMN = 'check_out';
  END IF;
  NEW.duration_min := round(greatest(0,
    extract(epoch FROM (NEW.check_out - NEW.check_in)) / 60
    - coalesce((SELECT sum(extract(epoch FROM (coalesce(b.ended_at, NEW.check_out) - b.started_at)) / 60)
                  FROM breaks b WHERE b.time_entry_id = NEW.id), 0)
  ));
  RETURN NEW;
END $$;

CREATE TRIGGER trg_calc_duration
  BEFORE UPDATE OF check_in, check_out ON time_entries
  FOR EACH ROW EXECUTE FUNCTION fn_calc_duration();

-- ── trg_leave_overlap: перетин із іншою не відхиленою заявкою ──────────────
CREATE FUNCTION fn_leave_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_clash leave_requests;
BEGIN
  IF NEW.status = 'rejected' THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_clash FROM leave_requests o
   WHERE o.employee_id = NEW.employee_id
     AND o.id IS DISTINCT FROM NEW.id
     AND o.status <> 'rejected'
     AND o.date_from <= NEW.date_to AND NEW.date_from <= o.date_to
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'CONFLICT: період перетинається з заявкою % – %',
      to_char(v_clash.date_from, 'DD.MM.YYYY'), to_char(v_clash.date_to, 'DD.MM.YYYY')
      USING ERRCODE = 'WT002';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_leave_overlap
  BEFORE INSERT OR UPDATE ON leave_requests
  FOR EACH ROW EXECUTE FUNCTION fn_leave_overlap();

-- ── trg_audit: журнал змін ──────────────────────────────────────────────────
-- Хто: сервер у транзакції виконує set_config('app.user_id', '<id>', true); без нього changed_by = NULL («Система»).
-- Текст для журналу екрана: set_config('app.audit_table'|'app.audit_label'|'app.audit_object'|'app.audit_details').
-- Мітка присвоюється лише першому рядку зазначеної таблиці й одразу скидається, тож каскадні дії не засмічують журнал.
-- app.skip_audit = '1' вимикає запис (сид демо-даних).
CREATE FUNCTION fn_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_old jsonb := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;
  v_by int := nullif(current_setting('app.user_id', true), '')::int;
  v_label text;
  v_object text;
  v_details text;
BEGIN
  IF current_setting('app.skip_audit', true) = '1' THEN
    RETURN NULL;
  END IF;
  IF TG_TABLE_NAME = 'employees' THEN
    v_old := v_old - 'password_hash';
    v_new := v_new - 'password_hash';
  END IF;
  IF current_setting('app.audit_table', true) = TG_TABLE_NAME THEN
    v_label := nullif(current_setting('app.audit_label', true), '');
    v_object := nullif(current_setting('app.audit_object', true), '');
    v_details := nullif(current_setting('app.audit_details', true), '');
    PERFORM set_config('app.audit_table', '', true);
  END IF;
  INSERT INTO audit_log (table_name, record_id, action, changed_by, old_data, new_data, label, object_name, details)
  VALUES (TG_TABLE_NAME,
          coalesce((v_new ->> 'id')::int, (v_old ->> 'id')::int),
          left(TG_OP, 1), v_by, v_old, v_new, v_label, v_object, v_details);
  RETURN NULL;
END $$;

CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON time_entries    FOR EACH ROW EXECUTE FUNCTION fn_audit();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON leave_requests  FOR EACH ROW EXECUTE FUNCTION fn_audit();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON employees       FOR EACH ROW EXECUTE FUNCTION fn_audit();
-- ext: клієнтський журнал (D26) показує й ці таблиці
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON departments     FOR EACH ROW EXECUTE FUNCTION fn_audit();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON positions       FOR EACH ROW EXECUTE FUNCTION fn_audit();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON work_schedules  FOR EACH ROW EXECUTE FUNCTION fn_audit();
