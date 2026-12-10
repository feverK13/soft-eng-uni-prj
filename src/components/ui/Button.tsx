import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

// Кнопка. Поділ праці (D15): КОЛІР, фон, рамка, радіус і тіні — класи .btn-* у theme.css;
// РОЗМІРИ, відступи, шрифтові розміри, анімації та геометрія псевдоелементів — утиліти Tailwind тут.
const buttonVariants = cva(
  [
    'btn relative inline-flex h-9 cursor-pointer select-none items-center justify-center gap-2 overflow-hidden whitespace-nowrap border px-4',
    'text-sm font-semibold leading-none transition duration-150 ease-out-soft disabled:cursor-not-allowed',
    // loading: смуга біжить по нижньому краю (колір смуги — у theme.css, keyframes btn-run — там само)
    'data-[loading=true]:pointer-events-none data-[loading=true]:before:absolute data-[loading=true]:before:bottom-0',
    'data-[loading=true]:before:left-0 data-[loading=true]:before:h-[3px] data-[loading=true]:before:w-2/5',
    "data-[loading=true]:before:animate-[btn-run_900ms_linear_infinite] data-[loading=true]:before:content-['']",
  ],
  {
    variants: {
      variant: {
        // головна дія на екрані — одна на блок; «тисне» в тінь при натисканні
        primary:
          'btn-primary enabled:hover:-translate-x-px enabled:hover:-translate-y-px enabled:active:translate-x-0.5 enabled:active:translate-y-0.5',
        // другорядна дія («Скасувати», «Експорт таблиці»); підкреслення біжить від краю до краю
        outline: [
          'btn-outline',
          "after:absolute after:bottom-0 after:left-0 after:h-0.5 after:w-full after:origin-left after:scale-x-0 after:content-['']",
          'after:transition-transform after:duration-200 after:ease-out-soft enabled:hover:after:scale-x-100',
        ],
        ghost: 'btn-ghost', // дія в шапці, іконки без рамки
        ok: 'btn-ok enabled:active:translate-y-px', // підтвердити / затвердити
        bad: 'btn-bad enabled:active:translate-y-px', // видалити / відхилити
      },
      size: {
        sm: 'h-7 px-2.5 text-xs',
        md: '',
        lg: 'h-11 px-6 text-[15px]',
        icon: 'w-9 px-0', // квадратна кнопка лише з іконкою (додай aria-label!)
        iconSm: 'h-7 w-7 px-0 text-xs',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

type Props = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    loading?: boolean // показує біжучу смугу внизу й блокує повторне натискання
    asChild?: boolean // відрендерити як інший елемент (наприклад <a>) без зміни вигляду
  }

export function Button({ variant, size, loading, asChild, className, type = 'button', ...props }: Props) {
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size }), className)}
      data-loading={loading ? 'true' : undefined}
      aria-busy={loading || undefined}
      {...props}
      disabled={props.disabled || loading}
    />
  )
}
