import { useState } from 'react'
import { useApi, useSnapshot } from '../api'
import { Brand } from '../components/Brand'
import { Button, Card, CardBody } from '../components/ui'
import { ROLES, ROLE_LABEL } from '../models'

type Props = {
  onLogin: (employeeId: number) => void
  error: string | null
}

// Екран входу: без логіну, пароля й реєстрації (D17). Користувач обирає конкретного демо-працівника (D27),
// роль береться з його запису.
export function LoginPage({ onLogin, error }: Props) {
  const api = useApi()
  const { employees, departments } = useSnapshot()
  const [resetError, setResetError] = useState<string | null>(null)
  const [resetting, setResetting] = useState(false)

  const handleReset = async () => {
    try {
      setResetError(null)
      setResetting(true)
      await api.resetDemo()
    } catch (e) {
      setResetError(e instanceof Error ? e.message : 'Не вдалося скинути дані')
    } finally {
      setResetting(false)
    }
  }

  const deptName = (id: number) => departments.find((d) => d.id === id)?.name ?? ''

  return (
    <div className="login-screen">
      <Card className="login-card">
        <CardBody className="login-body">
          <Brand />
          <p className="login-hint">Система обліку робочого часу. Оберіть, від чийого імені входите:</p>
          {(error || resetError) && <div className="alert-error">{error ?? resetError}</div>}
          {ROLES.map((role) => {
            const people = employees.filter((e) => e.role === role && e.isActive)
            if (people.length === 0) return null
            return (
              <section key={role} className="grid gap-2">
                <h2 className="text-xs font-semibold">{ROLE_LABEL[role]}</h2>
                <div className="login-roles">
                  {people.map((e) => (
                    <Button key={e.id} variant="outline" className="justify-between" onClick={() => onLogin(e.id)}>
                      <span>{e.fullName}</span>
                      {role !== 'admin' && <span className="text-xs font-normal">{deptName(e.departmentId)}</span>}
                    </Button>
                  ))}
                </div>
              </section>
            )
          })}
          <Button variant="ghost" size="sm" loading={resetting} onClick={handleReset}>
            Скинути демо-дані
          </Button>
        </CardBody>
      </Card>
    </div>
  )
}
