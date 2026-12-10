import * as DialogPrimitive from '@radix-ui/react-dialog'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/utils'

// Діалог на radix: фокус, Esc, клік повз вікна й доступність дає radix.
// Колір, фон, радіус і тінь — .dialog-* у theme.css; позиціонування, розміри, відступи й анімація входу — Tailwind тут.
// Складання: <Dialog><DialogContent tone="danger"><DialogHeader …/><DialogDescription/><DialogFooter/></DialogContent></Dialog>
export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

// Тон задає колір верхньої смуги та іконки: danger — видалення/помилка, warn — застереження,
// ok — підтвердження, info — довідка, default — нейтральний.
export type DialogTone = 'default' | 'danger' | 'warn' | 'ok' | 'info'

const TONE_CLASS: Record<DialogTone, string> = {
  default: '',
  danger: 'dialog-danger',
  warn: 'dialog-warn',
  ok: 'dialog-ok',
  info: 'dialog-info',
}

type ContentProps = ComponentProps<typeof DialogPrimitive.Content> & { tone?: DialogTone }

export function DialogContent({ tone = 'default', className, children, ...props }: ContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="dialog-overlay fixed inset-0 z-40 animate-[dialog-fade_200ms]" />
      <DialogPrimitive.Content
        className={cn(
          'dialog-content fixed left-1/2 top-1/2 z-50 w-[min(92vw,25rem)] -translate-x-1/2 -translate-y-1/2 border border-t-4',
          'animate-[dialog-in_200ms_cubic-bezier(0.2,0.7,0.2,1)]', // keyframes dialog-in — у theme.css
          TONE_CLASS[tone],
          className,
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

// Заголовок з іконкою зліва. Іконку передавай lucide-компонентом: <DialogHeader icon={<Trash2 />} title="…" />
export function DialogHeader({ icon, title }: { icon?: ReactNode; title: string }) {
  return (
    <div className="dialog-head flex items-center gap-2.5 border-b px-5 py-3.5">
      {icon && <span className="dialog-icon size-[18px] shrink-0 [&>svg]:size-full">{icon}</span>}
      <DialogPrimitive.Title className="text-base font-semibold">{title}</DialogPrimitive.Title>
    </div>
  )
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('dialog-desc px-5 py-4', className)} {...props} />
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('dialog-foot flex justify-end gap-2 border-t px-5 py-3', className)} {...props} />
}
