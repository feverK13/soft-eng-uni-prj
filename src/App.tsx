import { useState } from 'react'
import { ApiProvider, MockApi, SessionProvider, WsApi, useConnectionStatus, useSnapshot, type ApiClient } from './api'
import { AppHeader } from './components/AppHeader'
import { AdminPage } from './pages/AdminPage'
import { EmployeePage } from './pages/EmployeePage'
import { LoginPage } from './pages/LoginPage'
import { ManagerPage } from './pages/ManagerPage'
import { UiKitPage } from './pages/UiKitPage'

// Єдиний екземпляр даних: VITE_API=ws — сервер по WebSocket (ЛР3), інакше MockApi у браузері (ЛР2). Інтерфейс однаковий (D5).
const api: ApiClient =
  import.meta.env.VITE_API === 'ws' ? new WsApi(import.meta.env.VITE_WS_URL ?? 'ws://localhost:8080') : new MockApi()

const SESSION_KEY = 'worktime-user'

const readSavedUser = () => {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    return raw ? Number(raw) : null
  } catch {
    return null
  }
}

// Оболонка застосунку: до входу — екран входу, після — шапка й сторінка ролі.
export default function App() {
  // Каталог компонентів для розробки: адреса /#kit (див. UiKitPage).
  if (window.location.hash === '#kit') return <UiKitPage />

  return (
    <ApiProvider api={api}>
      <Shell />
    </ApiProvider>
  )
}

function Shell() {
  const { employees } = useSnapshot()
  const [userId, setUserId] = useState<number | null>(readSavedUser)
  const [error, setError] = useState<string | null>(null)
  const status = useConnectionStatus()

  // Користувача могли видалити (наприклад, скинули демо-дані) — тоді повертаємось на екран входу.
  const user = employees.find((e) => e.id === userId && e.isActive)

  const handleLogin = (id: number) => {
    try {
      setError(null)
      sessionStorage.setItem(SESSION_KEY, String(id))
      setUserId(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося увійти')
    }
  }

  const handleLogout = () => {
    try {
      sessionStorage.removeItem(SESSION_KEY)
      setUserId(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося вийти')
    }
  }

  const offline = status === 'open' ? null : status === 'connecting' ? 'Підключення до сервера…' : 'Немає зв’язку з сервером, перепідключення…'

  if (!user) return <LoginPage onLogin={handleLogin} error={error ?? offline} />

  return (
    <SessionProvider user={user}>
      <div className="app-shell">
        <AppHeader role={user.role} name={user.fullName} onLogout={handleLogout} />
        <main className="app-main">
          {(error ?? offline) && <div className="alert-error">{error ?? offline}</div>}
          {user.role === 'employee' && <EmployeePage />}
          {user.role === 'manager' && <ManagerPage />}
          {user.role === 'admin' && <AdminPage />}
        </main>
      </div>
    </SessionProvider>
  )
}
