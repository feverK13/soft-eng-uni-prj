import { Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { NORM_MINUTES, todayEntryOf, useApi, useSnapshot, useUser } from '../api'
import { useBoundModel } from '../hooks/useBoundModel'
import { fmtClock, fmtDate, fmtMinutes, fmtTime, isoDate, pad } from '../lib/utils'
import {
  LEAVE_STATUS_LABEL,
  LEAVE_TYPES,
  LEAVE_TYPE_LABEL,
  LeaveRequest,
  type LeaveStatus,
  type LeaveType,
} from '../models'
import { ConfirmDialog } from './ConfirmDialog'
import { HoursCell } from './HoursCell'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  Field,
  Table,
} from './ui'

// Екран «Мій день»: статус і таймер, власні заявки, табель за місяць.
// Спільний для працівника й керівника (D22). Дані й дії — через ApiClient (D28), користувач — із сесії (D27).

type ShiftState = 'idle' | 'working' | 'break' | 'done'

const SHIFT_BADGE: Record<ShiftState, { tone: 'outline' | 'live' | 'warn' | 'ok'; label: string }> = {
  idle: { tone: 'outline', label: 'Не на зміні' },
  working: { tone: 'live', label: 'На зміні' },
  break: { tone: 'warn', label: 'На перерві' },
  done: { tone: 'ok', label: 'Зміну завершено' },
}

const LEAVE_TONE: Record<LeaveStatus, 'warn' | 'ok' | 'bad'> = {
  pending: 'warn',
  approved: 'ok',
  rejected: 'bad',
}

type SheetRow =
  | { kind: 'work'; date: string; checkIn: string; checkOut: string | null; minutes: number; late: boolean }
  | { kind: 'leave'; date: string; type: LeaveType }
  | { kind: 'absent'; date: string }

const monthOptions = (today: Date) =>
  Array.from({ length: 6 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1)
    const label = d.toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' })
    return { value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, label }
  })

const MONTHS = monthOptions(new Date())

export function MyDay() {
  const api = useApi()
  const user = useUser()
  const snap = useSnapshot()

  const [now, setNow] = useState(() => new Date())
  const [month, setMonth] = useState(MONTHS[0].value)
  const [exitOpen, setExitOpen] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const entry = todayEntryOf(snap, user.id, now)
  const shift: ShiftState = !entry ? 'idle' : !entry.isOpen ? 'done' : entry.onBreak ? 'break' : 'working'
  const open = shift === 'working' || shift === 'break'

  // Таймер: щосекунди, поки зміна відкрита; інакше рідко — лише щоб «сьогодні» не застарівало.
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), open ? 1000 : 30000)
    return () => window.clearInterval(id)
  }, [open])

  const workedMs = entry ? entry.workedMinutes(now) * 60000 : 0
  const breakMs = entry ? entry.breakMinutes(now) * 60000 : 0

  // Виконує команду API: помилка показується в блоці над картками (правило: помилка видна користувачу).
  const run = async (action: () => Promise<void>) => {
    try {
      setBusy(true)
      setError(null)
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося виконати дію')
    } finally {
      setBusy(false)
      setNow(new Date())
    }
  }

  const myLeaves = useMemo(
    () => snap.leaves.filter((l) => l.employeeId === user.id).sort((a, b) => b.dateFrom.localeCompare(a.dateFrom)),
    [snap.leaves, user.id],
  )

  // Табель: записи часу + дні затвердженої відсутності (D20) + робочі дні без запису.
  const rows = useMemo(() => {
    const [y, m] = month.split('-').map(Number)
    const todayIso = isoDate(now)
    const result: SheetRow[] = []
    for (let day = 1; day <= 31; day++) {
      const d = new Date(y, m - 1, day)
      if (d.getMonth() !== m - 1) break
      const iso = isoDate(d)
      if (iso > todayIso || iso < user.hireDate) continue
      const e = snap.entries.find((x) => x.employeeId === user.id && isoDate(x.checkIn) === iso)
      if (e) {
        result.push({
          kind: 'work',
          date: iso,
          checkIn: fmtTime(e.checkIn),
          checkOut: e.checkOut ? fmtTime(e.checkOut) : null,
          minutes: e.workedMinutes(now),
          late: e.isLate,
        })
        continue
      }
      if (d.getDay() === 0 || d.getDay() === 6) continue
      const leave = myLeaves.find((l) => l.status === 'approved' && l.covers(iso))
      if (leave) result.push({ kind: 'leave', date: iso, type: leave.type })
      else if (iso < todayIso) result.push({ kind: 'absent', date: iso })
    }
    return result.reverse()
  }, [month, now, snap.entries, myLeaves, user.id, user.hireDate])

  const totalMinutes = rows.reduce((sum, r) => sum + (r.kind === 'work' ? r.minutes : 0), 0)
  const normMinutes = rows.filter((r) => r.kind !== 'leave').length * NORM_MINUTES

  const badge = SHIFT_BADGE[shift]

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {error && (
        <div className="alert-error lg:col-span-2" role="alert">
          {error}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Статус і таймер</CardTitle>
          <Badge tone={badge.tone}>{badge.label}</Badge>
        </CardHeader>
        <CardBody className="grid gap-4">
          <div>
            <div className="text-4xl font-semibold tabular-nums">{fmtClock(workedMs)}</div>
            <p className="mt-1 text-sm">
              {entry
                ? `Прихід ${fmtTime(entry.checkIn)}${entry.checkOut ? ` · вихід ${fmtTime(entry.checkOut)}` : ''} · перерва ${fmtClock(breakMs)}`
                : 'Зміну ще не розпочато'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => run(() => api.checkIn(user.id))} disabled={shift !== 'idle' || busy}>
              Прихід
            </Button>
            <Button variant="outline" onClick={() => run(() => api.toggleBreak(user.id))} disabled={!open || busy}>
              {shift === 'break' ? 'Продовжити' : 'Перерва'}
            </Button>
            <Button variant="bad" onClick={() => setExitOpen(true)} disabled={!open || busy}>
              Вихід
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Заявки на відпустку</CardTitle>
          <Button size="sm" onClick={() => setLeaveOpen(true)}>
            <Plus className="size-3.5" aria-hidden />
            Нова заявка
          </Button>
        </CardHeader>
        <CardBody className="p-0">
          {myLeaves.length === 0 ? (
            <p className="p-5 text-sm">Заявок немає</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Тип</th>
                  <th>Період</th>
                  <th className="num">Днів</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {myLeaves.map((l) => (
                  <tr key={l.id}>
                    <td>{LEAVE_TYPE_LABEL[l.type]}</td>
                    <td>
                      {fmtDate(l.dateFrom)}
                      {l.dateTo !== l.dateFrom && ` – ${fmtDate(l.dateTo)}`}
                    </td>
                    <td className="num">{l.workingDays}</td>
                    <td>
                      <Badge tone={LEAVE_TONE[l.status]} title={l.reviewComment || l.comment || undefined}>
                        {LEAVE_STATUS_LABEL[l.status]}
                      </Badge>
                      {l.status === 'rejected' && l.reviewComment && <span className="ml-2 text-xs">{l.reviewComment}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardBody>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Табель</CardTitle>
          <select
            className="field h-9 border px-3 text-sm capitalize"
            aria-label="Місяць"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          >
            {MONTHS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </CardHeader>
        <CardBody className="p-0">
          {rows.length === 0 ? (
            <p className="p-5 text-sm">За цей місяць записів немає</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Дата</th>
                  <th>Прихід</th>
                  <th>Вихід</th>
                  <th>Відпрацьовано</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  if (r.kind === 'work') {
                    return (
                      <tr key={r.date}>
                        <td>{fmtDate(r.date)}</td>
                        <td>{r.checkIn}</td>
                        <td>{r.checkOut ?? '—'}</td>
                        <td>
                          <HoursCell minutes={r.minutes} />
                        </td>
                        <td>
                          {r.checkOut === null ? (
                            <Badge tone="live">На зміні</Badge>
                          ) : r.late ? (
                            <Badge tone="warn">Запізнення</Badge>
                          ) : (
                            <Badge tone="ok">Норма</Badge>
                          )}
                        </td>
                      </tr>
                    )
                  }
                  return (
                    <tr key={r.date}>
                      <td>{fmtDate(r.date)}</td>
                      <td>—</td>
                      <td>—</td>
                      <td>—</td>
                      <td>
                        {r.kind === 'leave' ? (
                          <Badge tone="info">{LEAVE_TYPE_LABEL[r.type]}</Badge>
                        ) : (
                          <Badge tone="bad">Не з'явився</Badge>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </Table>
          )}
          <p className="border-t px-5 py-3 text-sm font-semibold">
            Разом: {fmtMinutes(totalMinutes)} з норми {Math.round(normMinutes / 60)} год
          </p>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={exitOpen}
        onOpenChange={setExitOpen}
        tone="ok"
        title="Підсумок дня"
        description={`Відпрацьовано ${fmtClock(workedMs)}, перерви ${fmtClock(breakMs)}. Завершити зміну?`}
        confirmLabel="Завершити зміну"
        onConfirm={() => api.checkOut(user.id)}
      />

      {leaveOpen && <LeaveDialog employeeId={user.id} onClose={() => setLeaveOpen(false)} />}
    </div>
  )
}

// Діалог нової заявки. Форма прив'язана до чернетки LeaveRequest (useBoundModel): кожне введення йде через
// сеттер моделі, ValidationError видно під полем одразу. Інші помилки (перетин з іншою заявкою) — у блоці форми.
function LeaveDialog({ employeeId, onClose }: { employeeId: number; onClose: () => void }) {
  const api = useApi()
  const form = useBoundModel(() => new LeaveRequest({ employeeId }), {
    parse: { type: (raw) => raw as LeaveType },
  })
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    if (!form.validate()) return
    try {
      setSaving(true)
      setFormError(null)
      await api.submitLeave(form.model)
      onClose()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Не вдалося зберегти заявку')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader icon={<Plus />} title="Нова заявка" />
        <div className="grid gap-3 px-5 py-4">
          <div className="grid">
            <label htmlFor="leave-type" className="field-label mb-1 block text-xs font-semibold">
              Тип
            </label>
            <select
              id="leave-type"
              className="field h-9 w-full border px-3 text-sm"
              value={form.get('type')}
              onChange={(e) => form.set('type', e.target.value)}
            >
              {LEAVE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {LEAVE_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 items-start gap-3">
            <Field label="З" type="date" value={form.get('dateFrom')} error={form.error('dateFrom')} onChange={(e) => form.set('dateFrom', e.target.value)} />
            <Field label="По" type="date" value={form.get('dateTo')} error={form.error('dateTo')} onChange={(e) => form.set('dateTo', e.target.value)} />
          </div>
          <Field label="Коментар" value={form.get('comment')} error={form.error('comment')} onChange={(e) => form.set('comment', e.target.value)} />
          {formError && <div className="alert-error">{formError}</div>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Скасувати
          </Button>
          <Button onClick={handleSave} loading={saving}>
            Подати заявку
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
