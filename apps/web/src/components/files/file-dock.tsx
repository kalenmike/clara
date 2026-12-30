import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { Button } from '@clara/ui/components/button'
import { Tabs, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { cn } from '@clara/ui/lib/utils'

const DOCK_ITEM =
  "size-7 max-md:size-11 [&_svg:not([class*='size-'])]:size-3.5 max-md:[&_svg]:size-5!"

/** One framed strip for every control of an open file. */
export function FileDock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      data-slot="file-dock"
      className="flex shrink-0 items-center gap-0.5 rounded-control border bg-card p-0.5 max-md:gap-0 max-md:p-0"
    >
      {children}
    </div>
  )
}

export function FileDockButton({
  label,
  active = false,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'variant' | 'size' | 'className' | 'title'> & {
  /** Names the control in its tooltip and to assistive technology. */
  label: string
  active?: boolean
}) {
  return (
    <DockTooltip label={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        className={cn(DOCK_ITEM, active && 'state-selected hover:state-selected')}
        {...props}
      >
        {children}
        <span className="sr-only">{label}</span>
      </Button>
    </DockTooltip>
  )
}

/** Icon-only tabs the size of the dock's buttons. */
export function FileDockTabs<T extends string>({
  label,
  value,
  onValueChange,
  tabs,
}: {
  label: string
  value: T
  onValueChange: (value: string) => void
  tabs: readonly { value: T; label: string; icon: ReactNode }[]
}) {
  return (
    <Tabs value={value} onValueChange={onValueChange}>
      <TabsList
        aria-label={label}
        separators={false}
        className="h-auto! gap-0.5 bg-transparent p-0 max-md:gap-0"
      >
        {tabs.map((tab) => (
          <DockTooltip key={tab.value} label={tab.label}>
            <TabsTrigger
              value={tab.value}
              aria-label={tab.label}
              icon={tab.icon}
              className={cn(DOCK_ITEM, 'h-7! p-0 max-md:h-11!')}
            />
          </DockTooltip>
        ))}
      </TabsList>
    </Tabs>
  )
}

function DockTooltip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
