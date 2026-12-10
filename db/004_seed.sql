-- WorkTime: демо-дані (повторюють src/api/seed.ts). Дати відраховуються від поточного дня.
-- fn_seed_demo() очищає таблиці й наповнює їх наново; її ж викликає «Скинути демо-дані» на сервері.
-- is_late і duration_min рахують тригери (приходи вставляються як відкриті зміни, потім закриваються).

CREATE FUNCTION fn_seed_demo() RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_today date := (now() AT TIME ZONE fn_tz())::date;
  v_sod   timestamptz := (v_today::timestamp + interval '1 minute') AT TIME ZONE fn_tz();
  r       record;
  v_back  int;
  v_day   date;
  v_dom   int;
  v_late  boolean;
  v_in    int;
  v_work  int;
  v_id    int;
  v_a     timestamptz;
  v_b     timestamptz;
  -- «n хвилин тому», але не раніше початку сьогоднішнього дня
  v_ago   CONSTANT text := 'greatest(now() - make_interval(mins => %s), %L::timestamptz)';
BEGIN
  PERFORM set_config('app.skip_audit', '1', true);
  TRUNCATE audit_log, breaks, time_entries, leave_requests, work_schedules, employees, positions, departments
    RESTART IDENTITY CASCADE;

  INSERT INTO departments (id, name) VALUES (1, 'Розробка'), (2, 'Якість');
  INSERT INTO positions (id, title) VALUES
    (1, 'Розробник'), (2, 'Тестувальник'), (3, 'Аналітик'), (4, 'Дизайнер'),
    (5, 'Керівник відділу'), (6, 'Системний адміністратор');

  INSERT INTO employees (id, full_name, login, password_hash, role, department_id, position_id, hire_date) VALUES
    (1, 'Савчук Дмитро',     'user1', '-', 'admin',    1, 6, '2022-03-01'),
    (2, 'Остапенко Віктор',  'user2', '-', 'manager',  1, 5, '2021-06-14'),
    (3, 'Іваненко Тарас',    'user3', '-', 'employee', 1, 1, '2023-02-10'),
    (4, 'Петренко Оксана',   'user4', '-', 'manager',  2, 5, '2022-09-05'),
    (5, 'Коваль Андрій',     'user5', '-', 'employee', 1, 1, '2024-01-15'),
    (6, 'Мельник Ірина',     'user6', '-', 'employee', 1, 3, '2023-11-20'),
    (7, 'Бондар Наталія',    'user7', '-', 'employee', 1, 4, '2024-05-06'),
    (8, 'Гнатюк Василь',     'user8', '-', 'employee', 2, 2, '2023-07-31'),
    (9, 'Лисенко Марта',     'user9', '-', 'employee', 2, 2, '2025-03-17');
  UPDATE departments SET manager_id = 2 WHERE id = 1;
  UPDATE departments SET manager_id = 4 WHERE id = 2;
  PERFORM setval(pg_get_serial_sequence('departments', 'id'), 2);
  PERFORM setval(pg_get_serial_sequence('positions', 'id'), 6);
  PERFORM setval(pg_get_serial_sequence('employees', 'id'), 9);

  -- Графіки: пн–пт 09:00–18:00 для всіх, крім адміна.
  INSERT INTO work_schedules (employee_id, weekday, start_time, end_time)
  SELECT e.id, d, '09:00', '18:00' FROM employees e, generate_series(1, 5) AS d WHERE e.role <> 'admin';

  -- Заявки в різних статусах. Одноденні — на робочий день.
  INSERT INTO leave_requests (id, employee_id, type, date_from, date_to, status, reviewed_by, comment, review_comment) VALUES
    (1, 6, 'vacation', v_today - 2,  v_today + 9,  'approved', 2,    'Відпустка', ''),
    (2, 8, 'sick',     v_today - 1,  v_today + 1,  'approved', 4,    'Застуда', ''),
    (3, 5, 'vacation', v_today + 12, v_today + 21, 'pending',  NULL, 'Зимова відпустка', ''),
    (4, 7, 'timeoff',  v_today + 6 + CASE extract(isodow FROM v_today + 6) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END,
                       v_today + 6 + CASE extract(isodow FROM v_today + 6) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END,
                       'pending', NULL, 'Сімейні обставини', ''),
    (5, 3, 'vacation', v_today - 40, v_today - 34, 'approved', 2,    'Відпустка', ''),
    (6, 3, 'timeoff',  v_today - 60 + CASE extract(isodow FROM v_today - 60) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END,
                       v_today - 60 + CASE extract(isodow FROM v_today - 60) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END,
                       'rejected', 2, '', 'Дедлайн проєкту'),
    (7, 9, 'timeoff',  v_today + 8 + CASE extract(isodow FROM v_today + 8) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END,
                       v_today + 8 + CASE extract(isodow FROM v_today + 8) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END,
                       'pending', NULL, '', ''),
    (8, 2, 'vacation', v_today + 30, v_today + 40, 'pending',  NULL, 'Літня відпустка', '');
  PERFORM setval(pg_get_serial_sequence('leave_requests', 'id'), 8);

  -- Історія: робочі дні за останні 75 діб (без днів затвердженої відсутності).
  FOR r IN SELECT id FROM employees WHERE role <> 'admin' ORDER BY id LOOP
    FOR v_back IN REVERSE 75..1 LOOP
      v_day := v_today - v_back;
      CONTINUE WHEN extract(isodow FROM v_day) > 5;
      CONTINUE WHEN EXISTS (SELECT 1 FROM leave_requests l
                             WHERE l.employee_id = r.id AND l.status = 'approved' AND v_day BETWEEN l.date_from AND l.date_to);
      v_dom  := extract(day FROM v_day);
      v_late := (v_dom + r.id) % 6 = 0;
      v_in   := CASE WHEN v_late THEN 555 + ((v_dom + r.id) % 10) ELSE 537 + ((v_dom * 3 + r.id) % 7) END;
      v_work := 450 + ((v_dom * 37 + r.id * 11) % 70);
      INSERT INTO time_entries (employee_id, check_in)
      VALUES (r.id, (v_day::timestamp + make_interval(mins => v_in)) AT TIME ZONE fn_tz())
      RETURNING id INTO v_id;
      INSERT INTO breaks (time_entry_id, started_at, ended_at)
      VALUES (v_id, (v_day::timestamp + make_interval(mins => v_in + 240)) AT TIME ZONE fn_tz(),
                    (v_day::timestamp + make_interval(mins => v_in + 285)) AT TIME ZONE fn_tz());
      UPDATE time_entries SET check_out = (v_day::timestamp + make_interval(mins => v_in + v_work + 45)) AT TIME ZONE fn_tz()
       WHERE id = v_id;
    END LOOP;
  END LOOP;

  -- Сьогодні: Коваль на зміні й на перерві, Бондар і Петренко на зміні, Лисенко вже пішла.
  EXECUTE format('SELECT ' || v_ago, 300, v_sod) INTO v_a;
  INSERT INTO time_entries (employee_id, check_in) VALUES (5, v_a) RETURNING id INTO v_id;
  EXECUTE format('SELECT ' || v_ago, 12, v_sod) INTO v_a;
  INSERT INTO breaks (time_entry_id, started_at) VALUES (v_id, v_a);

  EXECUTE format('SELECT ' || v_ago, 280, v_sod) INTO v_a;
  INSERT INTO time_entries (employee_id, check_in) VALUES (7, v_a);
  EXECUTE format('SELECT ' || v_ago, 320, v_sod) INTO v_a;
  INSERT INTO time_entries (employee_id, check_in) VALUES (4, v_a);

  EXECUTE format('SELECT ' || v_ago, 540, v_sod) INTO v_a;
  EXECUTE format('SELECT ' || v_ago, 60, v_sod) INTO v_b;
  IF v_b > v_a THEN -- вночі обидва зрізаються до початку дня: такий запис не створюємо
    INSERT INTO time_entries (employee_id, check_in) VALUES (9, v_a) RETURNING id INTO v_id;
    EXECUTE format('SELECT ' || v_ago, 300, v_sod) INTO v_a;
    EXECUTE format('SELECT ' || v_ago, 270, v_sod) INTO v_b;
    IF v_b > v_a THEN
      INSERT INTO breaks (time_entry_id, started_at, ended_at) VALUES (v_id, v_a, v_b);
    END IF;
    EXECUTE format('SELECT ' || v_ago, 60, v_sod) INTO v_b;
    UPDATE time_entries SET check_out = v_b WHERE id = v_id;
  END IF;

  PERFORM setval(pg_get_serial_sequence('time_entries', 'id'), (SELECT max(id) FROM time_entries));

  -- Журнал (як у клієнтському seed).
  INSERT INTO audit_log (table_name, record_id, action, changed_by, changed_at, label, object_name, details) VALUES
    ('employees',   9, 'I', 1, ((v_today - 4)::timestamp  + time '09:45') AT TIME ZONE fn_tz(), 'Додавання',   'Лисенко Марта', 'Працівник, Якість'),
    ('departments', 2, 'U', 1, ((v_today - 12)::timestamp + time '15:10') AT TIME ZONE fn_tz(), 'Редагування', 'Якість',        'керівник: Петренко Оксана');

  PERFORM set_config('app.skip_audit', '', true);
END $$;

SELECT fn_seed_demo();
