import { TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { Text } from '@clara/ui/components/typography'
import type { SidePanelTab } from '@/lib/storage'
import { cn } from '@clara/ui/lib/utils'
import { FilesIcon, InfoIcon, LinkSimpleIcon, PulseIcon, type Icon } from '@phosphor-icons/react'

const TABS: { value: SidePanelTab; label: string; icon: Icon; shortcut?: string }[] = [
  { value: 'info', label: 'Info', icon: InfoIcon, shortcut: 'ctrl+shift+x s' },
  { value: 'related', label: 'Related', icon: LinkSimpleIcon },
  { value: 'activity', label: 'Activity', icon: PulseIcon },
  { value: 'files', label: 'Files', icon: FilesIcon, shortcut: 'ctrl+shift+x f' },
]

/**
 * The right panel's icon tabs. The shared trigger owns selected and separator
 * styling, including after the list is portaled into the docked app header.
 */
export function SidePanelTabs({
  className,
  running = false,
}: {
  className?: string
  /** Background tasks or direct sub-agents still working on the open thread. */
  running?: boolean
}) {
  return (
    <TabsList
      aria-label="Panel tabs"
      data-navigation-native=""
      className={cn('justify-start max-md:h-11! max-md:p-0!', className)}
    >
      {TABS.map(({ value, label, icon: TabIcon, shortcut }) => {
        const pulsing = running && value === 'activity'
        return (
          <Tooltip key={value}>
            <TooltipTrigger asChild>
              <TabsTrigger
                value={value}
                aria-label={pulsing ? `${label}, tasks running` : label}
                icon={
                  <TabIcon className={cn('size-4 max-md:size-5', pulsing && 'clara-work-pulse')} />
                }
                className="w-8 flex-none max-md:w-11"
              />
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={4}>
              {label}
              {pulsing && ' · tasks running'}
              {shortcut && (
                <Text as="span" variant="inherit" tone="muted">
                  {shortcut}
                </Text>
              )}
            </TooltipContent>
          </Tooltip>
        )
      })}
    </TabsList>
  )
}
