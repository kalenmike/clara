import { TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { Text } from '@clara/ui/components/typography'
import type { SidePanelTab } from '@/lib/storage'
import { cn } from '@clara/ui/lib/utils'
import { BriefcaseIcon, FilesIcon, InfoIcon, type Icon } from '@phosphor-icons/react'

const TABS: { value: SidePanelTab; label: string; icon: Icon; shortcut?: string }[] = [
  { value: 'info', label: 'Info', icon: InfoIcon, shortcut: 'ctrl+x s' },
  { value: 'cases', label: 'Cases', icon: BriefcaseIcon },
  { value: 'files', label: 'Files', icon: FilesIcon, shortcut: 'ctrl+x f' },
]

/**
 * The right panel's icon tabs. They fill their row's height so the active
 * tab's underline lands on the row's bottom border.
 *
 * Active styles read `aria-selected` because the tooltip trigger overwrites the
 * tab's `data-state`. The underline is a real element because the docked list
 * is portaled out of the `group/tabs` ancestor the shared one depends on.
 */
export function SidePanelTabs({ className }: { className?: string }) {
  return (
    <TabsList
      variant="line"
      aria-label="Panel tabs"
      className={cn('h-full! min-w-0 flex-1 justify-start gap-0.5 p-0', className)}
    >
      {TABS.map(({ value, label, icon: TabIcon, shortcut }) => (
        <Tooltip key={value}>
          <TooltipTrigger asChild>
            <TabsTrigger
              value={value}
              aria-label={label}
              className="group/panel-tab h-full w-8 flex-none px-0 text-muted-foreground after:hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset aria-selected:text-foreground max-md:w-11 dark:aria-selected:text-foreground"
            >
              <TabIcon className="size-4 max-md:size-5" />
              <span
                aria-hidden
                className="absolute inset-x-1 -bottom-px h-0.5 bg-primary opacity-0 transition-opacity group-aria-selected/panel-tab:opacity-100"
              />
            </TabsTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            {label}
            {shortcut && (
              <Text as="span" variant="inherit" tone="muted">
                {shortcut}
              </Text>
            )}
          </TooltipContent>
        </Tooltip>
      ))}
    </TabsList>
  )
}
