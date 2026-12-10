import { ChevronUp } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/utils'

// Таблиця: <Table><thead><tr><th/>…</tr></thead><tbody>…</tbody></Table>
// Кольори, фон, рамки й жовтий маркер рядка при наведенні — .tbl у theme.css;
// відступи, розміри шрифту, вирівнювання й анімації — Tailwind тут (через [&_селектор] на самій таблиці).
const TABLE_LAYOUT = [
  'tbl w-full border-collapse text-left text-sm',
  // заголовки
  '[&_th]:whitespace-nowrap [&_th]:border-b-2 [&_th]:px-4 [&_th]:py-2.5 [&_th]:text-xs [&_th]:font-semibold',
  // комірки
  '[&_td]:border-b [&_td]:px-4 [&_td]:py-[11px] [&_td]:align-middle [&_tr:last-child_td]:border-b-0',
  '[&_.num]:text-right',
  // анімації рядка та жовтого маркера (колір маркера — у theme.css)
  '[&_tbody_tr]:transition-colors [&_tbody_tr]:duration-150 [&_td:first-child]:transition-shadow [&_td:first-child]:duration-200',
]

// Обгортка дає горизонтальну прокрутку на вузьких екранах.
export function Table({ className, children, ...props }: ComponentProps<'table'>) {
  return (
    <div className="overflow-x-auto">
      <table className={cn(TABLE_LAYOUT, className)} {...props}>
        {children}
      </table>
    </div>
  )
}

export type SortDirection = 'ascending' | 'descending'

type SortHeaderProps = {
  children: ReactNode
  direction?: SortDirection // undefined — стовпчик зараз не сортується
  onSort: () => void
  numeric?: boolean // вирівнювання праворуч для чисел і годин
}

// Заголовок стовпчика з сортуванням. Стрілка обертається за aria-sort на <th> (клас group).
export function SortHeader({ children, direction, onSort, numeric }: SortHeaderProps) {
  return (
    <th className={cn('group', numeric && 'num')} aria-sort={direction}>
      <button type="button" className="tbl-sort inline-flex cursor-pointer items-center gap-1.5" onClick={onSort}>
        {children}
        <ChevronUp
          aria-hidden
          className="size-2.5 opacity-50 transition-transform duration-200 ease-out-soft group-aria-[sort]:opacity-100 group-aria-[sort=descending]:rotate-180"
        />
      </button>
    </th>
  )
}
