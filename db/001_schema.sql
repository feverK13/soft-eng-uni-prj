-- WorkTime: схема БД за ЛР1 (розділ 7, рис. 11, табл. 2). PostgreSQL 15+.
-- Позначки «ext» — розширення відносно ЛР1 (див. таблицю розбіжностей у PROGRESS.md).

-- Часовий пояс підприємства: графіки роботи й «календарний день» інтерпретуються в ньому; зберігання — UTC.
CREATE FUNCTION fn_tz() RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'Europe/Kyiv'::text $$;

-- Кількість робочих днів (пн–пт) у періоді; IMMUTABLE, бо працює лише з цілими зсувами дат.
CREATE FUNCTION fn_workdays(d1 date, d2 date) RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT count(*)::int FROM generate_series(0, d2 - d1) AS i WHERE extract(isodow FROM d1 + i) < 6
$$;

CREATE TYPE user_role AS ENUM ('employee', 'manager', 'admin');
CREATE TYPE leave_type AS ENUM ('vacation', 'sick', 'timeoff');
CREATE TYPE leave_status AS ENUM ('pending', 'approved', 'rejected');

CREATE TABLE departments (
  id         serial PRIMARY KEY,
  name       varchar(100) NOT NULL UNIQUE,
  manager_id int,
  CONSTRAINT ck_departments_name CHECK (char_length(btrim(name)) >= 2)
);

CREATE TABLE positions (
  id    serial PRIMARY KEY,
  title varchar(100) NOT NULL UNIQUE,
  CONSTRAINT ck_positions_title CHECK (char_length(btrim(title)) >= 2)
);

CREATE TABLE employees (
  id            serial PRIMARY KEY,
  full_name     varchar(150) NOT NULL,
  login         varchar(50)  NOT NULL UNIQUE,
  password_hash text         NOT NULL,
  role          user_role    NOT NULL,
  department_id int          NOT NULL REFERENCES departments (id) ON DELETE RESTRICT,
  position_id   int          NOT NULL REFERENCES positions (id) ON DELETE RESTRICT,
  hire_date     date         NOT NULL,
  is_active     boolean      NOT NULL DEFAULT true,
  CONSTRAINT ck_employees_full_name CHECK (char_length(btrim(full_name)) >= 3)
);

ALTER TABLE departments
  ADD CONSTRAINT fk_departments_manager FOREIGN KEY (manager_id) REFERENCES employees (id) ON DELETE RESTRICT;

CREATE TABLE work_schedules (
  id          serial PRIMARY KEY,
  employee_id int      NOT NULL REFERENCES employees (id) ON DELETE RESTRICT,
  weekday     smallint NOT NULL,
  start_time  time     NOT NULL,
  end_time    time     NOT NULL,
  CONSTRAINT ck_schedules_weekday CHECK (weekday BETWEEN 1 AND 7),
  CONSTRAINT ck_schedules_time CHECK (end_time > start_time),
  CONSTRAINT uq_schedules_emp_day UNIQUE (employee_id, weekday)
);

CREATE TABLE time_entries (
  id           serial PRIMARY KEY,
  employee_id  int         NOT NULL REFERENCES employees (id) ON DELETE RESTRICT,
  check_in     timestamptz NOT NULL,
  check_out    timestamptz,
  duration_min int,
  is_late      boolean     NOT NULL DEFAULT false,
  CONSTRAINT ck_entries_out_after_in CHECK (check_out IS NULL OR check_out > check_in)
);
CREATE INDEX ix_entries_emp_in ON time_entries (employee_id, check_in);
-- Друга лінія захисту поруч із trg_single_open_entry: одна відкрита зміна на працівника.
CREATE UNIQUE INDEX ux_entries_one_open ON time_entries (employee_id) WHERE check_out IS NULL;

CREATE TABLE breaks (
  id            serial PRIMARY KEY,
  time_entry_id int         NOT NULL REFERENCES time_entries (id) ON DELETE CASCADE,
  started_at    timestamptz NOT NULL,
  ended_at      timestamptz,
  CONSTRAINT ck_breaks_end_after_start CHECK (ended_at IS NULL OR ended_at > started_at)
);
CREATE UNIQUE INDEX ux_breaks_one_open ON breaks (time_entry_id) WHERE ended_at IS NULL;

CREATE TABLE leave_requests (
  id             serial PRIMARY KEY,
  employee_id    int          NOT NULL REFERENCES employees (id) ON DELETE RESTRICT,
  type           leave_type   NOT NULL,
  date_from      date         NOT NULL,
  date_to        date         NOT NULL,
  status         leave_status NOT NULL DEFAULT 'pending',
  reviewed_by    int          REFERENCES employees (id) ON DELETE RESTRICT,
  comment        text         NOT NULL DEFAULT '',
  review_comment text         NOT NULL DEFAULT '', -- ext: коментар керівника (comment — працівника)
  CONSTRAINT ck_leave_dates CHECK (date_to >= date_from),
  CONSTRAINT ck_leave_workday CHECK (fn_workdays(date_from, date_to) >= 1), -- D30: хоча б один робочий день
  CONSTRAINT ck_leave_comment_len CHECK (char_length(comment) <= 300)
);
CREATE INDEX ix_leave_emp_from ON leave_requests (employee_id, date_from);

CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  table_name  text        NOT NULL,
  record_id   int,
  action      char(1)     NOT NULL,
  changed_by  int         REFERENCES employees (id) ON DELETE SET NULL, -- ext: історія переживає видалення автора
  changed_at  timestamptz NOT NULL DEFAULT now(),
  old_data    jsonb,
  new_data    jsonb,
  label       text,  -- ext: мітка дії для журналу екрана (Додавання/Редагування/Видалення/Корекція/Автозакриття)
  object_name text,  -- ext
  details     text,  -- ext
  CONSTRAINT ck_audit_action CHECK (action IN ('I', 'U', 'D'))
);
CREATE INDEX ix_audit_changed_at ON audit_log (changed_at DESC);

-- Supabase відкриває схему public через REST; RLS без політик закриває прямий доступ.
-- Сервер працює під роллю postgres, яка RLS обходить.
ALTER TABLE departments    ENABLE ROW LEVEL SECURITY;
ALTER TABLE positions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees      ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE time_entries   ENABLE ROW LEVEL SECURITY;
ALTER TABLE breaks         ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log      ENABLE ROW LEVEL SECURITY;
