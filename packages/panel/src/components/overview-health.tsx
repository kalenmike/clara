import {
  BellIcon,
  PlugsConnectedIcon,
  CaretRightIcon,
  CpuIcon,
  RadioIcon,
  HardDrivesIcon,
  HardDriveIcon,
  FlowArrowIcon,
} from '@phosphor-icons/react'
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import type { HealthItem } from '../lib/health.ts'
import type { PanelTab } from '../lib/tabs.ts'
import { usePeek } from '../lib/peek-context.tsx'

const ICONS: Record<HealthItem['key'], PhosphorIcon> = {
  hub: HardDrivesIcon,
  harness: PlugsConnectedIcon,
  local: CpuIcon,
  relay: RadioIcon,
  push: BellIcon,
  orchestration: FlowArrowIcon,
  storage: HardDriveIcon,
}

export function HealthTiles({
  items,
  onSelect,
}: {
  items: HealthItem[]
  onSelect: (tab: PanelTab) => void
}) {
  const { redact } = usePeek()

  return (
    <div className="panel-health-grid">
      {items.map((item) => {
        const Icon = ICONS[item.key]
        const detail = redact(item.detail)
        return (
          <Button
            key={item.key}
            type="button"
            variant="ghost"
            className={`panel-health-tile tone-${item.tone} h-auto w-full items-start justify-start rounded-none font-normal whitespace-normal focus-visible:ring-0 active:translate-y-0`}
            title={`${item.label}: ${detail}`}
            onClick={() => onSelect(item.tab)}
          >
            <span className="panel-health-icon">
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <span className="panel-health-copy">
              <Text
                as="span"
                variant="micro"
                weight="semibold"
                overline
                className="panel-health-label"
              >
                {item.label}
              </Text>
              <Text as="span" variant="body" weight="semibold" className="panel-health-status">
                {item.status}
              </Text>
              <Text as="span" variant="micro" tone="muted" className="panel-health-detail">
                {detail}
              </Text>
            </span>
            <CaretRightIcon className="panel-health-chevron size-3.5" aria-hidden="true" />
          </Button>
        )
      })}
    </div>
  )
}
