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
          <button
            key={item.key}
            type="button"
            className={`panel-health-tile tone-${item.tone}`}
            title={`${item.label}: ${detail}`}
            onClick={() => onSelect(item.tab)}
          >
            <span className="panel-health-icon">
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <span className="panel-health-copy">
              <span className="panel-health-label">{item.label}</span>
              <span className="panel-health-status">{item.status}</span>
              <span className="panel-health-detail">{detail}</span>
            </span>
            <CaretRightIcon className="panel-health-chevron size-3.5" aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )
}
