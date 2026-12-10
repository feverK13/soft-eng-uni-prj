import { CircleAlert, Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useApi, useSnapshot, useUser, type LogEntry, type Schedule } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { DepartmentReport } from '../components/DepartmentReport'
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
  RoleBadge,
  SortHeader,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type SortDirection,
} from '../components/ui'
import { useBoundModel } from '../hooks/useBoundModel'
import { fmtDate, fmtTime, isoDate } from '../lib/utils'
import { Department, Employee, ROLES, ROLE_LABEL, ValidationError, type Position, type Role, type TimeEntry } from '../models'

// Сторінка адміна (D2: без «Мого дня»): Працівники · Відділи та посади · Графіки · Корекція часу · Журнал.
// Дані й дії — через ApiClient (D28); журнал живий (D26): запис додає сам MockApi при кожній зміні.

const DAY_LABEL = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']

// ── Спільні шматки форм ───────────────────────────────────────────────────

type Option = { value: string; label: string }

function SelectField({ label, value, onChange, options, error }: {
  label: string
  value: string
  onChange: (v: string) => void
  options: Option[]
  error?: string
}) {
  return (
    <div className="grid">
      <label className="field-label mb-1 block text-xs font-semibold">
        {label}
        <select
          className="field mt-1 block h-9 w-full border px-3 text-sm font-normal"
          value={value}
          aria-invalid={error ? true : undefined}
          onChange={(e) => onChange(e.target.value)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {error && <p className="field-error mt-1 text-xs font-medium">{error}</p>}
    </div>
  )
}

// Діалог форми. Монтується лише поки відкритий (батько тримає стан «що редагуємо»), тому чернетка
// кожного разу починається з нуля. onSave — команда API: ValidationError показується біля поля, інші помилки — у формі.
function FormDialog({ title, icon, onClose, onSave, children }: {
  title: string
  icon: ReactNode
  onClose: () => void
  onSave: () => Promise<boolean | void> // false — не закривати (форма з прив'язкою вже показала помилки під полями)
  children: (errors: Record<string, string>) => ReactNode
}) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    try {
      setSaving(true)
      setErrors({})
      setFormError(null)
      if ((await onSave()) !== false) onClose()
    } catch (e) {
      if (e instanceof ValidationError) setErrors({ [e.field]: e.message })
      else setFormError(e instanceof Error ? e.message : 'Не вдалося зберегти')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader icon={icon} title={title} />
        <div className="grid gap-3 px-5 py-4">
          {children(errors)}
          {formError && <div className="alert-error">{formError}</div>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Скасувати
          </Button>
          <Button onClick={handleSave} loading={saving}>
            Зберегти
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RowActions({ onEdit, onDelete, name }: { onEdit?: () => void; onDelete: () => void; name: string }) {
  return (
    <div className="flex justify-end gap-1">
      {onEdit && (
        <Button variant="ghost" size="iconSm" aria-label={`Редагувати: ${name}`} onClick={onEdit}>
          <Pencil className="size-3.5" aria-hidden />
        </Button>
      )}
      <Button variant="ghost" size="iconSm" aria-label={`Видалити: ${name}`} onClick={onDelete}>
        <Trash2 className="size-3.5" aria-hidden />
      </Button>
    </div>
  )
}

// ── Сторінка ──────────────────────────────────────────────────────────────

export function AdminPage() {
  return (
    <Tabs defaultValue="employees">
      <TabsList>
        <TabsTrigger value="employees">Працівники</TabsTrigger>
        <TabsTrigger value="structure">Відділи та посади</TabsTrigger>
        <TabsTrigger value="schedules">Графіки</TabsTrigger>
        <TabsTrigger value="correction">Корекція часу</TabsTrigger>
        <TabsTrigger value="report">Звіт</TabsTrigger>
        <TabsTrigger value="log">Журнал</TabsTrigger>
      </TabsList>
      <TabsContent value="employees">
        <EmployeesTab />
      </TabsContent>
      <TabsContent value="structure">
        <StructureTab />
      </TabsContent>
      <TabsContent value="schedules">
        <SchedulesTab />
      </TabsContent>
      <TabsContent value="correction">
        <CorrectionTab />
      </TabsContent>
      <TabsContent value="report">
        <ReportTab />
      </TabsContent>
      <TabsContent value="log">
        <LogTab />
      </TabsContent>
    </Tabs>
  )
}

// ── Звіт ──────────────────────────────────────────────────────────────────

// Звіт адміна (UC_Report): той самий компонент, що у керівника, але відділ обирається.
function ReportTab() {
  const { departments } = useSnapshot()
  const [picked, setPicked] = useState('')
  const deptId = picked || String(departments[0]?.id ?? '')
  return (
    <div className="grid gap-6">
      <Card>
        <CardBody>
          <SelectField
            label="Відділ"
            value={deptId}
            onChange={setPicked}
            options={departments.map((d) => ({ value: String(d.id), label: d.name }))}
          />
        </CardBody>
      </Card>
      {deptId && <DepartmentReport key={deptId} departmentId={Number(deptId)} />}
    </div>
  )
}

// ── Працівники ────────────────────────────────────────────────────────────

function EmployeesTab() {
  const api = useApi()
  const user = useUser()
  const { employees, departments, positions } = useSnapshot()
  const [search, setSearch] = useState('')
  const [deptFilter, setDeptFilter] = useState('all')
  const [dir, setDir] = useState<SortDirection>('ascending')
  const [editing, setEditing] = useState<Employee | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Employee | null>(null)

  const deptName = (id: number) => departments.find((d) => d.id === id)?.name ?? '—'
  const posTitle = (id: number) => positions.find((p) => p.id === id)?.title ?? '—'

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const sign = dir === 'ascending' ? 1 : -1
    return employees
      .filter((e) => e.fullName.toLowerCase().includes(q) && (deptFilter === 'all' || e.departmentId === Number(deptFilter)))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'uk') * sign)
  }, [employees, search, deptFilter, dir])

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Працівники</CardTitle>
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus className="size-3.5" aria-hidden />
            Додати
          </Button>
        </CardHeader>
        <CardBody className="flex flex-wrap items-end gap-3 border-b">
          <Field
            label="Пошук"
            type="search"
            placeholder="Прізвище або ім'я"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-56"
          />
          <SelectField
            label="Відділ"
            value={deptFilter}
            onChange={setDeptFilter}
            options={[{ value: 'all', label: 'Усі відділи' }, ...departments.map((d) => ({ value: String(d.id), label: d.name }))]}
          />
        </CardBody>
        {rows.length === 0 ? (
          <CardBody>
            <p className="text-sm">Нікого не знайдено</p>
          </CardBody>
        ) : (
          <Table>
            <thead>
              <tr>
                <SortHeader direction={dir} onSort={() => setDir(dir === 'ascending' ? 'descending' : 'ascending')}>
                  ПІБ
                </SortHeader>
                <th>Роль</th>
                <th>Відділ</th>
                <th>Посада</th>
                <th>Найнятий</th>
                <th>Статус</th>
                <th aria-label="Дії" />
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td>{e.fullName}</td>
                  <td>
                    <RoleBadge role={e.role} />
                  </td>
                  <td>{deptName(e.departmentId)}</td>
                  <td>{posTitle(e.positionId)}</td>
                  <td>{fmtDate(e.hireDate)}</td>
                  <td>{e.isActive ? <Badge tone="ok">Активний</Badge> : <Badge tone="outline">Неактивний</Badge>}</td>
                  <td>
                    <RowActions name={e.fullName} onEdit={() => setEditing(e)} onDelete={() => setDeleting(e)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {editing && (
        <EmployeeDialog
          employee={editing === 'new' ? null : editing}
          departments={departments}
          positions={positions}
          onClose={() => setEditing(null)}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        tone="danger"
        title="Видалити працівника?"
        description={deleting ? `${deleting.fullName} буде видалено разом з його записами часу й заявками. Дію не можна скасувати.` : ''}
        confirmLabel="Видалити"
        onConfirm={async () => {
          if (deleting) await api.deleteEmployee(user.id, deleting.id)
        }}
      />
    </>
  )
}

function EmployeeDialog({ employee, departments, positions, onClose }: {
  employee: Employee | null
  departments: Department[]
  positions: Position[]
  onClose: () => void
}) {
  const api = useApi()
  const user = useUser()
  // Чернетка: копія наявного працівника або новий екземпляр; правила валідації — лише в класі Employee.
  const form = useBoundModel(
    () => employee?.clone() ?? new Employee({ departmentId: departments[0]?.id, positionId: positions[0]?.id }),
    { parse: { role: (raw) => raw as Role, departmentId: Number, positionId: Number } },
  )

  const handleSave = async () => {
    if (!form.validate()) return false
    await api.saveEmployee(user.id, form.model)
  }

  return (
    <FormDialog title={employee ? 'Редагування працівника' : 'Новий працівник'} icon={<Pencil />} onClose={onClose} onSave={handleSave}>
      {() => (
        <>
          <Field label="ПІБ" value={form.get('fullName')} error={form.error('fullName')} onChange={(e) => form.set('fullName', e.target.value)} />
          <div className="grid grid-cols-2 items-start gap-3">
            <SelectField
              label="Роль"
              value={form.get('role')}
              onChange={(v) => form.set('role', v)}
              options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
              error={form.error('role')}
            />
            <SelectField
              label="Відділ"
              value={form.get('departmentId')}
              onChange={(v) => form.set('departmentId', v)}
              options={departments.map((d) => ({ value: String(d.id), label: d.name }))}
              error={form.error('departmentId')}
            />
            <SelectField
              label="Посада"
              value={form.get('positionId')}
              onChange={(v) => form.set('positionId', v)}
              options={positions.map((p) => ({ value: String(p.id), label: p.title }))}
              error={form.error('positionId')}
            />
            <Field label="Дата найму" type="date" value={form.get('hireDate')} error={form.error('hireDate')} onChange={(e) => form.set('hireDate', e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.model.isActive} onChange={(e) => form.set('isActive', e.target.checked)} />
            Активний
          </label>
        </>
      )}
    </FormDialog>
  )
}

// ── Відділи та посади ─────────────────────────────────────────────────────

function StructureTab() {
  const api = useApi()
  const user = useUser()
  const { employees, departments, positions } = useSnapshot()
  const [editDept, setEditDept] = useState<Department | 'new' | null>(null)
  const [editPos, setEditPos] = useState<Position | 'new' | null>(null)
  const [delDept, setDelDept] = useState<Department | null>(null)
  const [delPos, setDelPos] = useState<Position | null>(null)

  const empName = (id: number | null) => employees.find((e) => e.id === id)?.fullName ?? '—'

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Відділи</CardTitle>
          <Button size="sm" onClick={() => setEditDept('new')}>
            <Plus className="size-3.5" aria-hidden />
            Додати
          </Button>
        </CardHeader>
        <Table>
          <thead>
            <tr>
              <th>Назва</th>
              <th>Керівник</th>
              <th className="num">Людей</th>
              <th aria-label="Дії" />
            </tr>
          </thead>
          <tbody>
            {departments.map((d) => (
              <tr key={d.id}>
                <td>{d.name}</td>
                <td>{empName(d.managerId)}</td>
                <td className="num">{employees.filter((e) => e.departmentId === d.id).length}</td>
                <td>
                  <RowActions name={d.name} onEdit={() => setEditDept(d)} onDelete={() => setDelDept(d)} />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Посади</CardTitle>
          <Button size="sm" onClick={() => setEditPos('new')}>
            <Plus className="size-3.5" aria-hidden />
            Додати
          </Button>
        </CardHeader>
        <Table>
          <thead>
            <tr>
              <th>Назва</th>
              <th className="num">Людей</th>
              <th aria-label="Дії" />
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => (
              <tr key={p.id}>
                <td>{p.title}</td>
                <td className="num">{employees.filter((e) => e.positionId === p.id).length}</td>
                <td>
                  <RowActions name={p.title} onEdit={() => setEditPos(p)} onDelete={() => setDelPos(p)} />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      {editDept && (
        <DepartmentDialog
          department={editDept === 'new' ? null : editDept}
          managers={employees.filter((e) => e.role === 'manager')}
          onClose={() => setEditDept(null)}
        />
      )}
      {editPos && <PositionDialog position={editPos === 'new' ? null : editPos} onClose={() => setEditPos(null)} />}

      <ConfirmDialog
        open={delDept !== null}
        onOpenChange={(open) => !open && setDelDept(null)}
        tone="danger"
        title="Видалити відділ?"
        description={delDept ? `Відділ «${delDept.name}» буде видалено.` : ''}
        confirmLabel="Видалити"
        onConfirm={async () => {
          if (delDept) await api.deleteDepartment(user.id, delDept.id)
        }}
      />
      <ConfirmDialog
        open={delPos !== null}
        onOpenChange={(open) => !open && setDelPos(null)}
        tone="danger"
        title="Видалити посаду?"
        description={delPos ? `Посаду «${delPos.title}» буде видалено.` : ''}
        confirmLabel="Видалити"
        onConfirm={async () => {
          if (delPos) await api.deletePosition(user.id, delPos.id)
        }}
      />
    </div>
  )
}

function DepartmentDialog({ department, managers, onClose }: {
  department: Department | null
  managers: Employee[]
  onClose: () => void
}) {
  const api = useApi()
  const user = useUser()
  const form = useBoundModel(() => department?.clone() ?? new Department(0), {
    parse: { managerId: (raw) => (raw === '' ? null : Number(raw)) },
    format: { managerId: (v) => (v === null ? '' : String(v)) },
  })

  const handleSave = async () => {
    if (!form.validate()) return false
    await api.saveDepartment(user.id, form.model)
  }

  return (
    <FormDialog title={department ? 'Редагування відділу' : 'Новий відділ'} icon={<Pencil />} onClose={onClose} onSave={handleSave}>
      {(apiErrors) => (
        <>
          <Field label="Назва" value={form.get('name')} error={form.error('name') ?? apiErrors.name} onChange={(e) => form.set('name', e.target.value)} />
          <SelectField
            label="Керівник"
            value={form.get('managerId')}
            onChange={(v) => form.set('managerId', v)}
            error={form.error('managerId') ?? apiErrors.managerId}
            options={[{ value: '', label: 'Не призначено' }, ...managers.map((m) => ({ value: String(m.id), label: m.fullName }))]}
          />
        </>
      )}
    </FormDialog>
  )
}

function PositionDialog({ position, onClose }: { position: Position | null; onClose: () => void }) {
  const api = useApi()
  const user = useUser()
  const [title, setTitle] = useState(position?.title ?? '')

  return (
    <FormDialog
      title={position ? 'Редагування посади' : 'Нова посада'}
      icon={<Pencil />}
      onClose={onClose}
      onSave={() => api.savePosition(user.id, { id: position?.id, title })}
    >
      {(errors) => <Field label="Назва" value={title} error={errors.title} onChange={(e) => setTitle(e.target.value)} />}
    </FormDialog>
  )
}

// ── Графіки ───────────────────────────────────────────────────────────────

const hoursOf = (s: Schedule) => {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  return (mins(s.end) - mins(s.start)) / 60
}

const daysText = (days: number[]) => [...days].sort().map((d) => DAY_LABEL[d - 1]).join(', ')

function SchedulesTab() {
  const { employees, schedules } = useSnapshot()
  const [editing, setEditing] = useState<Schedule | null>(null)

  const empName = (id: number) => employees.find((e) => e.id === id)?.fullName ?? '—'
  const rows = [...schedules].sort((a, b) => empName(a.employeeId).localeCompare(empName(b.employeeId), 'uk'))

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Графіки роботи</CardTitle>
        </CardHeader>
        <Table>
          <thead>
            <tr>
              <th>Працівник</th>
              <th>Початок</th>
              <th>Кінець</th>
              <th>Дні</th>
              <th className="num">Годин на день</th>
              <th aria-label="Дії" />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.employeeId}>
                <td>{empName(s.employeeId)}</td>
                <td>{s.start}</td>
                <td>{s.end}</td>
                <td>{daysText(s.days)}</td>
                <td className="num">{hoursOf(s)}</td>
                <td>
                  <div className="flex justify-end">
                    <Button variant="ghost" size="iconSm" aria-label={`Редагувати графік: ${empName(s.employeeId)}`} onClick={() => setEditing(s)}>
                      <Pencil className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      {editing && <ScheduleDialog schedule={editing} name={empName(editing.employeeId)} onClose={() => setEditing(null)} />}
    </>
  )
}

function ScheduleDialog({ schedule, name, onClose }: { schedule: Schedule; name: string; onClose: () => void }) {
  const api = useApi()
  const user = useUser()
  const [start, setStart] = useState(schedule.start)
  const [end, setEnd] = useState(schedule.end)
  const [days, setDays] = useState(schedule.days)

  const toggleDay = (d: number) => setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]))

  return (
    <FormDialog
      title={`Графік: ${name}`}
      icon={<Pencil />}
      onClose={onClose}
      onSave={() => api.saveSchedule(user.id, { employeeId: schedule.employeeId, start, end, days })}
    >
      {(errors) => (
        <>
          <div className="grid grid-cols-2 items-start gap-3">
            <Field label="Початок" type="time" value={start} error={errors.start} onChange={(e) => setStart(e.target.value)} />
            <Field label="Кінець" type="time" value={end} error={errors.end} onChange={(e) => setEnd(e.target.value)} />
          </div>
          <fieldset>
            <legend className="field-label mb-1 text-xs font-semibold">Робочі дні</legend>
            <div className="flex flex-wrap gap-3">
              {DAY_LABEL.map((label, i) => (
                <label key={label} className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={days.includes(i + 1)} onChange={() => toggleDay(i + 1)} />
                  {label}
                </label>
              ))}
            </div>
            {errors.days && <p className="field-error mt-1 text-xs font-medium">{errors.days}</p>}
          </fieldset>
        </>
      )}
    </FormDialog>
  )
}

// ── Корекція запису часу ──────────────────────────────────────────────────

const yesterdayIso = () => {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return isoDate(d)
}

type Notice = { tone: 'error' | 'ok'; text: string }

function CorrectionTab() {
  const { employees, entries } = useSnapshot()
  const staff = employees.filter((e) => e.role !== 'admin')
  const [employeeId, setEmployeeId] = useState(String(staff[0]?.id ?? ''))
  const [date, setDate] = useState(yesterdayIso)
  const [entryId, setEntryId] = useState<number | null>(null)
  const [dateError, setDateError] = useState<string | undefined>()
  const [message, setMessage] = useState<Notice | null>(null)

  const entry = entryId === null ? null : (entries.find((e) => e.id === entryId) ?? null)

  const handleFind = () => {
    setDateError(undefined)
    setMessage(null)
    if (!date) {
      setDateError('Вкажіть дату')
      return
    }
    const found = entries.find((e) => e.employeeId === Number(employeeId) && isoDate(e.checkIn) === date)
    if (!found) {
      setEntryId(null)
      setMessage({ tone: 'error', text: 'За цю дату запису немає (вихідний, відсутність або майбутній день)' })
    } else if (!found.checkOut) {
      setEntryId(null)
      setMessage({ tone: 'error', text: 'Зміна ще відкрита — коригувати можна лише завершені записи' })
    } else {
      setEntryId(found.id)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Корекція запису часу</CardTitle>
      </CardHeader>
      <CardBody className="grid gap-4">
        <div className="flex flex-wrap items-start gap-3">
          <SelectField
            label="Працівник"
            value={employeeId}
            onChange={(v) => {
              setEmployeeId(v)
              setEntryId(null)
            }}
            options={staff.map((e) => ({ value: String(e.id), label: e.fullName }))}
          />
          <Field
            label="Дата"
            type="date"
            value={date}
            error={dateError}
            onChange={(e) => {
              setDate(e.target.value)
              setEntryId(null)
            }}
          />
          <Button className="mt-5" variant="outline" onClick={handleFind}>
            Знайти запис
          </Button>
        </div>

        {message && (
          <div className={message.tone === 'error' ? 'alert-error' : 'text-sm font-semibold'} role={message.tone === 'error' ? 'alert' : 'status'}>
            {message.tone === 'error' && <CircleAlert className="mr-1.5 inline size-4" aria-hidden />}
            {message.text}
          </div>
        )}

        {entry && <CorrectionForm key={entry.id} entry={entry} date={date} onNotice={setMessage} />}
      </CardBody>
    </Card>
  )
}

// Форма корекції прив'язана до копії TimeEntry: час приходу/виходу йде через сеттери моделі.
// Причина корекції — не поле моделі, а параметр команди (потрапляє в журнал).
function CorrectionForm({ entry, date, onNotice }: { entry: TimeEntry; date: string; onNotice: (n: Notice | null) => void }) {
  const api = useApi()
  const user = useUser()
  const atDate = (raw: string) => new Date(`${date}T${raw}`)
  const form = useBoundModel(() => entry.clone(), {
    parse: { checkIn: atDate, checkOut: atDate },
    format: { checkIn: (d) => fmtTime(d), checkOut: (d) => (d ? fmtTime(d) : '') },
  })
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | undefined>()
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    if (!form.validate()) return
    try {
      setSaving(true)
      setReasonError(undefined)
      onNotice(null)
      await api.correctEntry(user.id, form.model, reason)
      onNotice({ tone: 'ok', text: 'Зміни збережено, запис додано до журналу' })
    } catch (e) {
      if (e instanceof ValidationError && e.field === 'reason') setReasonError(e.message)
      else onNotice({ tone: 'error', text: e instanceof Error ? e.message : 'Не вдалося зберегти' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-3 border-t pt-4">
      <div className="grid max-w-md grid-cols-2 items-start gap-3">
        <Field label="Прихід" type="time" value={form.get('checkIn')} error={form.error('checkIn')} onChange={(e) => form.set('checkIn', e.target.value)} />
        <Field label="Вихід" type="time" value={form.get('checkOut')} error={form.error('checkOut')} onChange={(e) => form.set('checkOut', e.target.value)} />
      </div>
      <Field className="max-w-md" label="Причина корекції" value={reason} error={reasonError} onChange={(e) => setReason(e.target.value)} />
      <div>
        <Button onClick={handleSave} loading={saving}>
          Зберегти зміни
        </Button>
      </div>
    </div>
  )
}

// ── Журнал ────────────────────────────────────────────────────────────────

type LogFilter = 'all' | LogEntry['category']

const LOG_FILTERS: { value: LogFilter; label: string }[] = [
  { value: 'all', label: 'Усі' },
  { value: 'employees', label: 'Працівники' },
  { value: 'departments', label: 'Відділи' },
  { value: 'schedules', label: 'Графіки' },
  { value: 'corrections', label: 'Корекції' },
]

const ACTION_TONE: Record<string, 'ok' | 'info' | 'bad' | 'warn'> = {
  Додавання: 'ok',
  Редагування: 'info',
  Видалення: 'bad',
  Корекція: 'warn',
  Автозакриття: 'warn',
}

function LogTab() {
  const { log } = useSnapshot()
  const [filter, setFilter] = useState<LogFilter>('all')
  const [dir, setDir] = useState<SortDirection>('descending')

  const rows = useMemo(() => {
    const sign = dir === 'ascending' ? 1 : -1
    return log.filter((l) => filter === 'all' || l.category === filter).sort((a, b) => (a.at.getTime() - b.at.getTime()) * sign)
  }, [log, filter, dir])

  return (
    <Card>
      <CardHeader>
        <CardTitle>Журнал змін</CardTitle>
        <div className="flex flex-wrap gap-1.5">
          {LOG_FILTERS.map((f) => (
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
      {rows.length === 0 ? (
        <CardBody>
          <p className="text-sm">Записів немає</p>
        </CardBody>
      ) : (
        <Table>
          <thead>
            <tr>
              <SortHeader direction={dir} onSort={() => setDir(dir === 'ascending' ? 'descending' : 'ascending')}>
                Дата
              </SortHeader>
              <th>Хто</th>
              <th>Дія</th>
              <th>Об'єкт</th>
              <th>Зміна</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id}>
                <td className="whitespace-nowrap">
                  {fmtDate(l.at)} {fmtTime(l.at)}
                </td>
                <td>{l.actor}</td>
                <td>
                  <Badge tone={ACTION_TONE[l.action] ?? 'info'}>{l.action}</Badge>
                </td>
                <td>{l.object}</td>
                <td>{l.change}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  )
}
