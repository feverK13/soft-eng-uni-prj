import { LogOut } from 'lucide-react'
import type { Role } from '../models'
import { Brand } from './Brand'
import { RoleBadge } from './ui/Badge'
import { Button } from './ui/Button'

type Props = {
  role: Role
  name: string
  onLogout: () => void
}

// Шапка застосунку на темному тлі: бренд ліворуч, користувач, роль і «Вийти» праворуч.
export function AppHeader({ role, name, onLogout }: Props) {
  return (
    <header className="app-header flex items-center justify-between gap-1 py-2.5 px-6">
      <Brand />
      <div className="app-user">
        <span className="text-sm font-semibold">{name}</span>
        <RoleBadge role={role} />
        <Button variant="ghost" size="sm" onClick={onLogout}>
          <LogOut className="icon" aria-hidden />
          Вийти
        </Button>
      </div>
    </header>
  )
}
