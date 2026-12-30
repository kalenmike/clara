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
 * The right panel's icon tabs. The shared trigger owns selected and separator
 * styling, including after the list is portaled into the docked app header.
 */
export function SidePanelTabs({ className }: { className?: string }) {
  return (
    <TabsList
      aria-label="Panel tabs"
      className={cn('min-w-0 flex-1 max-md:h-11! max-md:p-0!', className)}
    >
      {TABS.map(({ value, label, icon: TabIcon, shortcut }) => (
        <Tooltip key={value}>
          <TooltipTrigger asChild>
            <TabsTrigger
              value={value}
              aria-label={label}
              icon={<TabIcon className="size-4 max-md:size-5" />}
              className="w-8 flex-none max-md:w-11"
            />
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
