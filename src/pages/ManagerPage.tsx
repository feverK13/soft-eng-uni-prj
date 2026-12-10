import { CircleCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { presenceOf, todayEntryOf, useApi, useSnapshot, useUser, type Presence } from '../api'
import { DepartmentReport } from '../components/DepartmentReport'
import { HoursCell } from '../components/HoursCell'
import { MyDay } from '../components/MyDay'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  Field,
  SortHeader,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type SortDirection,
} from '../components/ui'
import { useNow } from '../hooks/useNow'
import { fmtDate } from '../lib/utils'
import {
  LEAVE_STATUS_LABEL,
  LEAVE_TYPE_LABEL,
  type LeaveRequest,
  type LeaveStatus,
} from '../models'

// Сторінка керівника (D23): «Мій день» (спільний MyDay, D22) · «Відділ» · «Заявки» · «Звіт».
// Дані — зі знімка ApiClient (D28); керівник бачить свій відділ (відділ береться із запису користувача, D27).

const PRESENCE_BADGE: Record<Presence, { tone: 'live' | 'warn' | 'bad' | 'info' | 'outline'; label: string }> = {
  working: { tone: 'live', label: 'На зміні' },
  break: { tone: 'warn', label: 'На перерві' },
  absent: { tone: 'bad', label: 'Не прийшов' },
  vacation: { tone: 'info', label: 'Відпустка' },
  sick: { tone: 'info', label: 'Лікарняний' },
  done: { tone: 'outline', label: 'Пішов' },
}

const LEAVE_TONE: Record<LeaveStatus, 'warn' | 'ok' | 'bad'> = { pending: 'warn', approved: 'ok', rejected: 'bad' }

/** Заявки, які розглядає цей керівник: працівників його відділу та інших керівників (власні не розглядає). */
function useReviewable(): LeaveRequest[] {
  const user = useUser()
  const { employees, leaves } = useSnapshot()
  return useMemo(
    () =>
      leaves
        .filter((l) => {
          const owner = employees.find((e) => e.id === l.employeeId)
          if (!owner) return false
          if (owner.role === 'manager') return owner.id !== user.id
          return owner.role === 'employee' && owner.departmentId === user.departmentId
        })
        .sort((a, b) => b.dateFrom.localeCompare(a.dateFrom)),
    [employees, leaves, user.id, user.departmentId],
  )
}

export function ManagerPage() {
  const pending = useReviewable().filter((r) => r.status === 'pending').length

  return (
    <Tabs defaultValue="day">
      <TabsList>
        <TabsTrigger value="day">Мій день</TabsTrigger>
        <TabsTrigger value="team">Відділ</TabsTrigger>
        <TabsTrigger value="requests">Заявки{pending > 0 && ` (${pending})`}</TabsTrigger>
        <TabsTrigger value="report">Звіт</TabsTrigger>
      </TabsList>
      <TabsContent value="day">
        <MyDay />
      </TabsContent>
      <TabsContent value="team">
        <TeamTab />
      </TabsContent>
      <TabsContent value="requests">
        <RequestsTab />
      </TabsContent>
      <TabsContent value="report">
        <ReportTab />
      </TabsContent>
    </Tabs>
  )
}

// ── Відділ ────────────────────────────────────────────────────────────────

type SortKey = 'name' | 'checkIn' | 'minutes'

type TeamRow = {
  id: number
  name: string
  position: string
  presence: Presence
  checkIn: Date | null
  minutes: number
  late: boolean
}

function TeamTab() {
  const user = useUser()
  const snap = useSnapshot()
  const now = useNow(30000)
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDirection }>({ key: 'name', dir: 'ascending' })

  const team = useMemo<TeamRow[]>(
    () =>
      snap.employees
        .filter((e) => e.departmentId === user.departmentId && e.role !== 'admin' && e.isActive)
        .map((e) => {
          const entry = todayEntryOf(snap, e.id, now)
          return {
            id: e.id,
            name: e.fullName,
            position: snap.positions.find((p) => p.id === e.positionId)?.title ?? '—',
            presence: presenceOf(snap, e.id, now),
            checkIn: entry?.checkIn ?? null,
            minutes: entry ? entry.workedMinutes(now) : 0,
            late: entry?.isLate ?? false,
          }
        }),
    [snap, now, user.departmentId],
  )

  const onShift = team.filter((m) => m.presence === 'working' || m.presence === 'break').length
  const away = team.filter((m) => m.presence === 'absent' || m.presence === 'vacation' || m.presence === 'sick').length
  const late = team.filter((m) => m.late).length

  const rows = useMemo(() => {
    const sign = sort.dir === 'ascending' ? 1 : -1
    return [...team].sort((a, b) => {
      if (sort.key === 'minutes') return (a.minutes - b.minutes) * sign
      if (sort.key === 'checkIn') return ((a.checkIn?.getTime() ?? Infinity) - (b.checkIn?.getTime() ?? Infinity)) * sign
      return a.name.localeCompare(b.name, 'uk') * sign
    })
  }, [team, sort])

  const toggle = (key: SortKey) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'ascending' ? 'descending' : 'ascending' }))
  const dirFor = (key: SortKey) => (sort.key === key ? sort.dir : undefined)
  const deptName = snap.departments.find((d) => d.id === user.departmentId)?.name ?? ''

  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Counter label="На зміні" value={onShift} />
        <Counter label="Відсутні" value={away} />
        <Counter label="Запізнилися" value={late} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Присутність відділу{deptName && ` «${deptName}»`}</CardTitle>
          <span className="text-sm">
            зараз на зміні: {onShift} з {team.length}
          </span>
        </CardHeader>
        <Table>
          <thead>
            <tr>
              <SortHeader direction={dirFor('name')} onSort={() => toggle('name')}>
                Працівник
              </SortHeader>
              <th>Посада</th>
              <th>Статус</th>
              <SortHeader direction={dirFor('checkIn')} onSort={() => toggle('checkIn')}>
                Прихід
              </SortHeader>
              <SortHeader direction={dirFor('minutes')} onSort={() => toggle('minutes')}>
                Сьогодні
              </SortHeader>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => {
              const b = PRESENCE_BADGE[m.presence]
              return (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td>{m.position}</td>
                  <td>
                    <Badge tone={b.tone}>{b.label}</Badge>
                    {m.late && (
                      <Badge tone="warn" className="ml-1.5">
                        Запізнення
                      </Badge>
                    )}
                  </td>
                  <td>{m.checkIn ? `${String(m.checkIn.getHours()).padStart(2, '0')}:${String(m.checkIn.getMinutes()).padStart(2, '0')}` : '—'}</td>
                  <td>{m.minutes > 0 ? <HoursCell minutes={m.minutes} /> : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </Table>
      </Card>
    </div>
  )
}

function Counter({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardBody>
        <div className="text-xs font-semibold">{label}</div>
        <div className="mt-1 text-3xl font-semibold tabular-nums">{value}</div>
      </CardBody>
    </Card>
  )
}

// ── Заявки ────────────────────────────────────────────────────────────────

type Filter = 'pending' | LeaveStatus | 'all'

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'pending', label: 'Очікують' },
  { value: 'approved', label: 'Затверджені' },
  { value: 'rejected', label: 'Відхилені' },
  { value: 'all', label: 'Усі' },
]

function RequestsTab() {
  const { employees } = useSnapshot()
  const requests = useReviewable()
  const [filter, setFilter] = useState<Filter>('pending')
  const [selected, setSelected] = useState<LeaveRequest | null>(null)

  const shown = requests.filter((r) => filter === 'all' || r.status === filter)
  const nameOf = (id: number) => employees.find((e) => e.id === id)?.fullName ?? '—'

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Заявки</CardTitle>
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <Button
                key={f.value}
                size="sm"
                variant={filter === f.value ? 'primary' : 'outline'}
                aria-pressed={filter === f.value}
                onClick={() => setFilter(f.value)}
              >
                {f.label}
              </Button>
            ))}
          </div>
        </CardHeader>
        {shown.length === 0 ? (
          <CardBody>
            <p className="text-sm">Немає заявок за цим фільтром</p>
          </CardBody>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Працівник</th>
                <th>Тип</th>
                <th>Період</th>
                <th className="num">Днів</th>
                <th>Коментар</th>
                <th>Статус</th>
                <th aria-label="Дії" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td>{nameOf(r.employeeId)}</td>
                  <td>{LEAVE_TYPE_LABEL[r.type]}</td>
                  <td>
                    {fmtDate(r.dateFrom)}
                    {r.dateTo !== r.dateFrom && ` – ${fmtDate(r.dateTo)}`}
                  </td>
                  <td className="num">{r.workingDays}</td>
                  <td>{r.reviewComment || r.comment || '—'}</td>
                  <td>
                    <Badge tone={LEAVE_TONE[r.status]}>{LEAVE_STATUS_LABEL[r.status]}</Badge>
                  </td>
                  <td className="text-right">
                    {r.status === 'pending' && (
                      <Button size="sm" variant="outline" onClick={() => setSelected(r)}>
                        Розглянути
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {selected && <DecisionDialog request={selected} ownerName={nameOf(selected.employeeId)} onClose={() => setSelected(null)} />}
    </>
  )
}

// Діалог рішення по заявці (багатовіконність за планом). Помилка (валідація чи правило API) видна біля поля.
function DecisionDialog({ request, ownerName, onClose }: { request: LeaveRequest; ownerName: string; onClose: () => void }) {
  const api = useApi()
  const user = useUser()
  const { employees, leaves } = useSnapshot()
  const [comment, setComment] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<LeaveStatus | null>(null)

  // Графік відсутності відділу на дати заявки (колеги з відпусткою/лікарняним/відгулом), щоб не відпустити забагато людей одразу.
  const deptId = employees.find((e) => e.id === request.employeeId)?.departmentId
  const overlaps = leaves
    .filter((l) => l.id !== request.id && l.employeeId !== request.employeeId && l.status !== 'rejected' && l.dateFrom <= request.dateTo && request.dateFrom <= l.dateTo)
    .map((l) => ({ leave: l, owner: employees.find((e) => e.id === l.employeeId) }))
    .filter((x) => x.owner && x.owner.departmentId === deptId)

  const decide = async (status: LeaveStatus) => {
    try {
      setBusy(status)
      setError(null)
      await api.decideLeave(request.id, status, comment, user.id)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося зберегти рішення')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent tone="info">
        <DialogHeader icon={<CircleCheck />} title="Рішення по заявці" />
        <DialogDescription>
          {ownerName} · {LEAVE_TYPE_LABEL[request.type].toLowerCase()} {fmtDate(request.dateFrom)}
          {request.dateTo !== request.dateFrom && ` – ${fmtDate(request.dateTo)}`} ({request.workingDays} роб. дн.)
          {request.comment && <span className="mt-1 block">«{request.comment}»</span>}
        </DialogDescription>
        <div className="grid gap-1 px-5 pb-3">
          <p className="text-xs font-semibold">Відсутні у відділі в ці дати</p>
          {overlaps.length === 0 ? (
            <p className="text-xs text-muted-foreground">Колег із відсутністю в цей період немає</p>
          ) : (
            <ul className="grid gap-1">
              {overlaps.map(({ leave, owner }) => (
                <li key={leave.id} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium">{owner?.fullName}</span>
                  <span className="text-muted-foreground">
                    {LEAVE_TYPE_LABEL[leave.type].toLowerCase()} {fmtDate(leave.dateFrom)}
                    {leave.dateTo !== leave.dateFrom && ` – ${fmtDate(leave.dateTo)}`}
                  </span>
                  <Badge tone={LEAVE_TONE[leave.status]}>{LEAVE_STATUS_LABEL[leave.status]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="px-5 pb-4">
          <Field label="Коментар керівника" value={comment} error={error ?? undefined} onChange={(e) => setComment(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy !== null}>
            Скасувати
          </Button>
          <Button variant="bad" onClick={() => decide('rejected')} loading={busy === 'rejected'} disabled={busy !== null}>
            Відхилити
          </Button>
          <Button variant="ok" onClick={() => decide('approved')} loading={busy === 'approved'} disabled={busy !== null}>
            Затвердити
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Звіт ──────────────────────────────────────────────────────────────────

function ReportTab() {
  const user = useUser()
  return <DepartmentReport departmentId={user.departmentId} />
}
