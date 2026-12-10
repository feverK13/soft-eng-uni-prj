import { useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { HoursCell } from '../components/HoursCell'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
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
import { ROLES } from '../models'

type DialogKind = 'delete' | 'error' | 'warn' | 'ok' | null

const ROWS = [
  {
    name: 'Іваненко Тарас',
    dept: 'Розробка',
    inAt: '08:02',
    minutes: 348,
    status: <Badge tone="live">На зміні</Badge>,
  },
  {
    name: 'Шевченко Оксана',
    dept: 'Бухгалтерія',
    inAt: '08:00',
    minutes: 490,
    status: <Badge tone="ok">Затверджено</Badge>,
  },
  {
    name: 'Бондаренко Ґліб',
    dept: 'Підтримка',
    inAt: '09:41',
    minutes: 249,
    status: <Badge tone="warn">Запізнення</Badge>,
  },
  { name: 'Мельник Юлія', dept: 'Дизайн', inAt: '—', minutes: 0, status: <Badge tone="bad">Відсутній</Badge> },
]

// Каталог компонентів для розробки: відкривається за адресою /#kit (без входу).
// Тут видно всі варіанти й стани, тому зручно правити вигляд компонента й одразу бачити результат.
// Перед захистом цю сторінку можна лишити як демонстрацію дизайн-системи або прибрати з App.tsx.
export function UiKitPage() {
  const [dialog, setDialog] = useState<DialogKind>(null)
  const [sort, setSort] = useState<SortDirection>('descending')
  const [loading, setLoading] = useState(false)

  const rows = [...ROWS].sort((a, b) => (sort === 'ascending' ? a.minutes - b.minutes : b.minutes - a.minutes))

  const fakeSave = () => {
    setLoading(true)
    setTimeout(() => setLoading(false), 1500)
  }

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-6 py-8">
      <h1 className="text-2xl font-bold">Компоненти WorkTime</h1>

      <Card>
        <CardHeader>
          <CardTitle>Кнопки</CardTitle>
        </CardHeader>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button>Відмітити прихід</Button>
            <Button variant="outline">Експорт таблиці</Button>
            <Button variant="ghost">Докладніше</Button>
            <Button variant="ok">Затвердити</Button>
            <Button variant="bad">Відхилити</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm">Малий</Button>
            <Button size="lg">Великий</Button>
            <Button disabled>Недоступно</Button>
            <Button variant="outline" onClick={fakeSave} loading={loading}>
              Зберегти зміни
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Бейджі та ролі</CardTitle>
        </CardHeader>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Badge tone="live">На зміні</Badge>
            <Badge tone="ok">Затверджено</Badge>
            <Badge tone="warn">Запізнення</Badge>
            <Badge tone="bad">Відсутній</Badge>
            <Badge tone="info">Відпустка</Badge>
            <Badge tone="outline">Чернетка</Badge>
          </div>
          {/* Ролі показуємо на темному тлі, як у шапці. */}
          <div className="flex flex-wrap gap-6 rounded-md bg-ink p-4">
            {ROLES.map((r) => (
              <RoleBadge key={r} role={r} />
            ))}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Форма</CardTitle>
        </CardHeader>
        <CardBody className="grid max-w-sm gap-4">
          <Field label="ПІБ" defaultValue="Іваненко Тарас Ґеоргійович" />
          <Field label="Дата прийому" defaultValue="не вказано" error="Вкажіть дату прийому" />
        </CardBody>
      </Card>

      <Tabs defaultValue="team">
        <TabsList>
          <TabsTrigger value="team">Відділ</TabsTrigger>
          <TabsTrigger value="requests">Заявки</TabsTrigger>
          <TabsTrigger value="report">Звіт</TabsTrigger>
        </TabsList>
        <TabsContent value="team">
          <Card>
            <CardHeader>
              <CardTitle>Присутність відділу</CardTitle>
              <Button variant="outline" size="sm">
                Експорт таблиці
              </Button>
            </CardHeader>
            <Table>
              <thead>
                <tr>
                  <th>Працівник</th>
                  <th>Прихід</th>
                  <SortHeader
                    numeric
                    direction={sort}
                    onSort={() => setSort(sort === 'ascending' ? 'descending' : 'ascending')}
                  >
                    Відпрацьовано
                  </SortHeader>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name}>
                    <td>
                      <div className="tbl-name">{r.name}</div>
                      <div className="tbl-sub">{r.dept}</div>
                    </td>
                    <td>{r.inAt}</td>
                    <td className="num">
                      <HoursCell minutes={r.minutes} />
                    </td>
                    <td>{r.status}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </TabsContent>
        <TabsContent value="requests">Заявки</TabsContent>
        <TabsContent value="report">Звіт</TabsContent>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle>Діалоги</CardTitle>
        </CardHeader>
        <CardBody className="flex flex-wrap gap-2">
          <Button variant="bad" onClick={() => setDialog('delete')}>
            Видалити запис
          </Button>
          <Button variant="outline" onClick={() => setDialog('error')}>
            Показати помилку
          </Button>
          <Button variant="outline" onClick={() => setDialog('warn')}>
            Незбережені зміни
          </Button>
          <Button onClick={() => setDialog('ok')}>Підтвердити табель</Button>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(o) => !o && setDialog(null)}
        tone="danger"
        title="Видалити запис?"
        description="Запис за 9 грудня буде видалено з табеля. Цю дію не можна скасувати."
        confirmLabel="Видалити запис"
        cancelLabel="Залишити"
        onConfirm={() => new Promise((resolve) => setTimeout(resolve, 800))}
      />
      <ConfirmDialog
        open={dialog === 'error'}
        onOpenChange={(o) => !o && setDialog(null)}
        tone="danger"
        title="Не вдалося зберегти"
        description="Відхід не може бути раніше за прихід. Перевірте час і спробуйте ще раз."
        detail="VALIDATION_ERROR · requestId 4f2a-91c0"
        confirmLabel="Спробувати ще раз"
        cancelLabel="Закрити"
        onConfirm={() => {
          throw new Error('Сервер недоступний (демо помилки в діалозі)')
        }}
      />
      <ConfirmDialog
        open={dialog === 'warn'}
        onOpenChange={(o) => !o && setDialog(null)}
        tone="warn"
        title="Є незбережені зміни"
        description="Якщо вийти зараз, внесені правки до табеля буде втрачено."
        confirmLabel="Зберегти зміни"
        cancelLabel="Вийти без збереження"
        onConfirm={() => undefined}
      />
      <ConfirmDialog
        open={dialog === 'ok'}
        onOpenChange={(o) => !o && setDialog(null)}
        tone="ok"
        title="Підтвердити табель?"
        description="Табель за грудень буде передано на затвердження. Редагувати записи після цього не можна."
        confirmLabel="Підтвердити"
        onConfirm={() => undefined}
      />
    </main>
  )
}
