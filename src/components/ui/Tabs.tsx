import * as TabsPrimitive from '@radix-ui/react-tabs'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

// Вкладки на radix (клавіатура стрілками, aria). Колір, фон і колір підкреслення — .tabs-* у theme.css;
// розкладка, відступи, шрифт і геометрія підкреслення, що виїжджає зліва направо, — Tailwind тут.
export const Tabs = TabsPrimitive.Root

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn('tabs-list flex gap-1 border-b px-5', className)} {...props} />
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'tabs-trigger relative cursor-pointer px-3.5 py-3 font-semibold transition-colors duration-150',
        "after:absolute after:inset-x-0 after:-bottom-px after:h[3px] after:scale-x-0 after:content-['']",
        'after:transition-transform after:duration-200 after:ease-out-soft data-[state=active]:after:scale-x-100',
        className,
      )}
      {...props}
    />
  )
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('pt-5', className)} {...props} />
}
