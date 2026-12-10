import { CircleAlert, CircleCheck, Info, Trash2, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from './ui/Button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, type DialogTone } from './ui/Dialog'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  tone?: DialogTone
  title: string
  description: string
  detail?: string // технічний рядок (код помилки, requestId) у моноширинному блоці
  confirmLabel: string // дієслово дії: «Видалити запис», а не «Так»
  cancelLabel?: string
  onConfirm: () => void | Promise<void>
}

const TONE_ICON: Record<DialogTone, ReactNode> = {
  default: <Info />,
  info: <Info />,
  danger: <Trash2 />,
  warn: <TriangleAlert />,
  ok: <CircleCheck />,
}

// Діалог підтвердження дії (видалення, затвердження) з показом помилки всередині.
// Якщо onConfirm кидає помилку — діалог лишається відкритим і показує текст (правило: помилка видна користувачу).
export function ConfirmDialog({
  open,
  onOpenChange,
  tone = 'default',
  title,
  description,
  detail,
  confirmLabel,
  cancelLabel = 'Скасувати',
  onConfirm,
}: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleConfirm = async () => {
    try {
      setBusy(true)
      setError(null)
      await onConfirm()
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося виконати дію')
    } finally {
      setBusy(false)
    }
  }

  const handleOpenChange = (next: boolean) => {
    if (!next) setError(null)
    onOpenChange(next)
  }

  const variantFor = (t: DialogTone) => (t === 'danger' ? 'bad' : t === 'ok' ? 'ok' : 'primary')

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent tone={tone}>
        <DialogHeader icon={error ? <CircleAlert /> : TONE_ICON[tone]} title={title} />
        <DialogDescription>{description}</DialogDescription>
        {detail && <div className="dialog-detail">{detail}</div>}
        {error && <div className="alert-error mx-5 mb-4">{error}</div>}
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={variantFor(tone)} onClick={handleConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
