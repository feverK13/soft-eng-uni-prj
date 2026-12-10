-- WorkTime: табель (v_timesheet) і звіт по відділу (fn_department_report), ЛР1.

-- Табель: одна зміна = один рядок; для відкритої зміни час рахується до now().
CREATE VIEW v_timesheet AS
SELECT te.id                                      AS entry_id,
       te.employee_id,
       e.full_name,
       e.department_id,
       (te.check_in AT TIME ZONE fn_tz())::date   AS work_date,
       te.check_in,
       te.check_out,
       CASE WHEN te.check_out IS NULL
            THEN greatest(0, extract(epoch FROM (now() - te.check_in)) / 60 - coalesce(b.break_min, 0))
            ELSE te.duration_min::numeric
       END                                        AS worked_minutes,
       te.is_late
  FROM time_entries te
  JOIN employees e ON e.id = te.employee_id
  LEFT JOIN LATERAL (
    SELECT sum(extract(epoch FROM (coalesce(br.ended_at, now()) - br.started_at)) / 60) AS break_min
      FROM breaks br WHERE br.time_entry_id = te.id
  ) b ON te.check_out IS NULL;

-- Права таблиць застосовуються й до виду (інакше Data API Supabase обійшов би RLS).
ALTER VIEW v_timesheet SET (security_invoker = true);

-- Звіт по відділу за період (≤ 1 рік, D3): години, норма (робочі дні без затверджених відсутностей × 480 хв),
-- запізнення, дні відсутності, понаднормові (за кожну зміну понад 480 хв).
CREATE FUNCTION fn_department_report(p_dept int, p_from date, p_to date)
RETURNS TABLE (employee_id int, full_name varchar, worked_minutes int, norm_minutes int,
               late_count int, leave_days int, overtime_minutes int)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
  v_last date := least(p_to, (now() AT TIME ZONE fn_tz())::date);
BEGIN
  IF p_to < p_from THEN
    RAISE EXCEPTION 'VALIDATION: кінець періоду раніше за початок' USING ERRCODE = 'WT004';
  END IF;
  IF p_to - p_from + 1 > 366 THEN
    RAISE EXCEPTION 'VALIDATION: період не може перевищувати 1 рік' USING ERRCODE = 'WT004';
  END IF;
  RETURN QUERY
  SELECT e.id, e.full_name,
         coalesce(t.worked, 0), coalesce(d.workdays, 0) * 480,
         coalesce(t.late, 0), coalesce(d.leave_days, 0), coalesce(t.overtime, 0)
    FROM employees e
    LEFT JOIN LATERAL (
      SELECT round(sum(ts.worked_minutes))::int                          AS worked,
             count(*) FILTER (WHERE ts.is_late)::int                     AS late,
             round(sum(greatest(ts.worked_minutes - 480, 0)))::int       AS overtime
        FROM v_timesheet ts
       WHERE ts.employee_id = e.id AND ts.work_date BETWEEN p_from AND p_to
    ) t ON true
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE NOT x.on_leave)::int AS workdays,
             count(*) FILTER (WHERE x.on_leave)::int     AS leave_days
        FROM (
          SELECT EXISTS (SELECT 1 FROM leave_requests l
                          WHERE l.employee_id = e.id AND l.status = 'approved'
                            AND p_from + i BETWEEN l.date_from AND l.date_to) AS on_leave
            FROM generate_series(0, v_last - p_from) AS i
           WHERE extract(isodow FROM p_from + i) < 6
        ) x
    ) d ON true
   WHERE e.department_id = p_dept AND e.role <> 'admin'
   ORDER BY e.id;
END $$;
