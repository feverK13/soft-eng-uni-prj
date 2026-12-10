import { Clock } from 'lucide-react'

export function Brand() {
  return (
    <div className="app-brand">
      <Clock className="app-brand-icon" aria-hidden />
      <span>WorkTime</span>
    </div>
  )
}
