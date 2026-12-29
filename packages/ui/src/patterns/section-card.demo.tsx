import { useState } from 'react'
import { BellIcon, GearSixIcon } from '@phosphor-icons/react'
import { Button } from '../components/button'
import { Switch } from '../components/switch'
import { KeyValue } from './key-value'
import { Notice } from './notice'
import { SectionCard } from './section-card'
import { StatusBadge } from './status-badge'

export default function SectionCardDemo() {
  const [enabled, setEnabled] = useState(true)

  return (
    <div className="flex flex-col gap-3">
      <SectionCard
        title="Notifications"
        description="Choose what this client shows for thread activity."
        icon={<BellIcon />}
        action={<StatusBadge tone="success">Live</StatusBadge>}
        control={
          <Switch
            checked={enabled}
            onCheckedChange={setEnabled}
            aria-label="Enable notifications"
          />
        }
        notice={
          <div className="px-(--card-spacing)">
            <Notice tone="info" title="Quiet hours">
              Notifications are muted from 22:00 to 08:00.
            </Notice>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline">
            Notification settings
          </Button>
          <span className="text-body text-muted-foreground">
            {enabled ? 'Notifications are on.' : 'Notifications are off.'}
          </span>
        </div>
      </SectionCard>

      <SectionCard
        title="Advanced settings"
        description="Connection and retention options."
        icon={<GearSixIcon />}
        collapsible
        defaultOpen
      >
        <div>
          <KeyValue label="Relay">Enabled</KeyValue>
          <KeyValue label="History retention" mono>
            30 days
          </KeyValue>
        </div>
      </SectionCard>
    </div>
  )
}
