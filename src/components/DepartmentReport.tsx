import { useMemo, useState } from 'react'
import { buildReport, useSnapshot, type ReportRow } from '../api'
import { Button, Card, CardBody, CardHeader, CardTitle, Field, Table } from './ui'
import { useNow } from '../hooks/useNow'
import { downloadCsv, fmtDate, fmtMinutes, isoDate, parseISODate } from '../lib/utils'
import { ValidationError } from '../models'

const MAX_REPORT_DAYS = 366 // D3: період звіту ≤ 1 рік

/** Звіт по відділу за період (≤ 1 рік, D3): години, норма, запізнення, відсутності, понаднормові; експорт CSV. Спільний для керівника й адміна. */
export function DepartmentReport({ departmentId }: { departmentId: number }) {
  const snap = useSnapshot()
  const now = useNow(60000)
  const [from, setFrom] = useState(() => isoDate(new Date(now.getFullYear(), now.getMonth(), 1)))
  const [to, setTo] = useState(() => isoDate(now))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [period, setPeriod] = useState<{ from: string; to: string } | null>(null)

  // Звіт рахується зі знімка, тож оновлюється разом з даними (нова корекція, нова відпустка тощо).
  const rows: ReportRow[] | null = useMemo(
    () => (period ? buildReport(snap, departmentId, period.from, period.to, now) : null),
    [snap, period, departmentId, now],
  )

  // Перевірка D3: «по» не раніше за «з», період не більше року.
  const handleGenerate = () => {
    try {
      setErrors({})
      if (!from) throw new ValidationError('from', 'Вкажіть початок періоду')
      if (!to) throw new ValidationError('to', 'Вкажіть кінець періоду')
      if (to < from) throw new ValidationError('to', 'Кінець не може бути раніше за початок')
      const days = (parseISODate(to).getTime() - parseISODate(from).getTime()) / 86400000 + 1
      if (days > MAX_REPORT_DAYS) throw new ValidationError('to', 'Період не може перевищувати 1 рік')
      setPeriod({ from, to })
    } catch (e) {
      if (e instanceof ValidationError) setErrors({ [e.field]: e.message })
      else setErrors({ to: e instanceof Error ? e.message : 'Не вдалося сформувати звіт' })
    }
  }

  const handleExport = () => {
    try {
      if (!rows || !period) return
      downloadCsv(`report_${period.from}_${period.to}.csv`, [
        ['Працівник', 'Відпрацьовано, хв', 'Норма, хв', 'Понаднормові, хв', 'Запізнень', 'Днів відсутності'],
        ...rows.map((r) => [r.name, r.minutes, r.norm, r.overtime, r.late, r.leaveDays]),
      ])
    } catch (e) {
      setErrors({ to: e instanceof Error ? e.message : 'Не вдалося експортувати' })
    }
  }

  const total = rows?.reduce(
    (t, r) => ({
      minutes: t.minutes + r.minutes,
      norm: t.norm + r.norm,
      overtime: t.overtime + r.overtime,
      late: t.late + r.late,
      leaveDays: t.leaveDays + r.leaveDays,
    }),
    { minutes: 0, norm: 0, overtime: 0, late: 0, leaveDays: 0 },
  )

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Звіт по відділу</CardTitle>
        </CardHeader>
        <CardBody className="flex flex-wrap items-start gap-3">
          <Field label="З" type="date" value={from} error={errors.from} onChange={(e) => setFrom(e.target.value)} />
          <Field label="По" type="date" value={to} error={errors.to} onChange={(e) => setTo(e.target.value)} />
          <Button className="mt-5" onClick={handleGenerate}>
            Сформувати
          </Button>
        </CardBody>
      </Card>

      {rows && total && period && (
        <Card>
          <CardHeader>
            <CardTitle>
              Результат · {fmtDate(period.from)} – {fmtDate(period.to)}
            </CardTitle>
            <Button variant="outline" size="sm" onClick={handleExport}>
              Експорт CSV
            </Button>
          </CardHeader>
          <Table>
            <thead>
              <tr>
                <th>Працівник</th>
                <th className="num">Відпрацьовано</th>
                <th className="num">Норма</th>
                <th className="num">Понаднормові</th>
                <th className="num">Запізнень</th>
                <th className="num">Днів відсутності</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.employeeId}>
                  <td>{r.name}</td>
                  <td className="num">{fmtMinutes(r.minutes)}</td>
                  <td className="num">{fmtMinutes(r.norm)}</td>
                  <td className="num">{fmtMinutes(r.overtime)}</td>
                  <td className="num">{r.late}</td>
                  <td className="num">{r.leaveDays}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td>Разом</td>
                <td className="num">{fmtMinutes(total.minutes)}</td>
                <td className="num">{fmtMinutes(total.norm)}</td>
                <td className="num">{fmtMinutes(total.overtime)}</td>
                <td className="num">{total.late}</td>
                <td className="num">{total.leaveDays}</td>
              </tr>
            </tbody>
          </Table>
        </Card>
      )}
    </div>
  )
}
