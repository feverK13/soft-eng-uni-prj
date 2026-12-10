import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { ROLE_LABEL, type Role } from '../../models'
import { cn } from '../../lib/utils'

const BASE =
  "inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap border px-2 text-xs font-semibold before:size-1.5 before:content-['']"

const badgeVariants = cva(['badge', BASE], {
  variants: {
    tone: {
      ok: 'badge-ok', // затверджено, присутній
      warn: 'badge-warn', // запізнення, очікує
      bad: 'badge-bad', // відсутній, відхилено
      info: 'badge-info', // нейтральна інформація (відпустка)
      outline: 'badge-outline', // чернетка, «у розробці»
      live: 'badge-live before:animate-[badge-blink_1.4s_steps(2,jump-none)_infinite]',
    },
  },
  defaultVariants: { tone: 'info' },
})

type Props = ComponentProps<'span'> & VariantProps<typeof badgeVariants>

export function Badge({ tone, className, ...props }: Props) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />
}

const ROLE_LAYOUT: Record<Role, string> = {
  employee: '',
  manager: 'border-0 border-b-2 px-0.5',
  admin: '',
}

export function RoleBadge({ role, className }: { role: Role; className?: string }) {
  return (
    <span
      className={cn(
        'badge badge-role',
        `badge-${role}`,
        BASE,
        'tracking-[0.02em] before:hidden',
        ROLE_LAYOUT[role],
        className,
      )}
    >
      {ROLE_LABEL[role]}
    </span>
  )
}
