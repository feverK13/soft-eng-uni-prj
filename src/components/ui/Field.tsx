import * as Label from '@radix-ui/react-label'
import { useId, type ComponentProps } from 'react'
import { cn } from '../../lib/utils'

type Props = ComponentProps<'input'> & {
  label: string
  error?: string // текст помилки валідації (з ValidationError моделі)
}

// Поле форми: підпис + input + повідомлення про помилку.
// Колір, фон, рамка, радіус і жовте кільце фокуса — .field* у theme.css; розміри, відступи й шрифт — Tailwind тут.
export function Field({ label, error, id, className, ...props }: Props) {
  const auto = useId()
  const inputId = id ?? auto
  const errorId = `${inputId}-error`

  return (
    <div className={cn('grid', className)}>
      <Label.Root htmlFor={inputId} className="field-label mb-1 block text-xs font-semibold">
        {label}
      </Label.Root>
      <input
        id={inputId}
        className="field h-9 w-full border px-3 text-sm transition duration-150 focus:outline-none"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...props}
      />
      {error && (
        <p id={errorId} className="field-error mt-1 text-xs font-medium">
          {error}
        </p>
      )}
    </div>
  )
}
