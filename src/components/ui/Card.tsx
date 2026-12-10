import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

// Картка: <Card><CardHeader><CardTitle/>…дії…</CardHeader><CardBody>…</CardBody></Card>
// Фон, колір рамки, радіус і тінь — .card / .card-head у theme.css; розміри, відступи й розкладка — Tailwind тут.
export function Card({ className, ...props }: ComponentProps<'section'>) {
  return <section className={cn('card border', className)} {...props} />
}

export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('card-head flex items-center justify-between gap-3 border-b px-5 py-3.5', className)}
      {...props}
    />
  )
}

export function CardTitle({ className, ...props }: ComponentProps<'h2'>) {
  return <h2 className={cn('text-base font-semibold', className)} {...props} />
}

export function CardBody({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('p-5', className)} {...props} />
}
