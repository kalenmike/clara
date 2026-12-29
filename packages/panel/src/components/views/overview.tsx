import { useState } from 'react'
import { SignOutIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader } from '@clara/ui/components/card'
import type { PanelEvent, PanelSnapshot } from '@clara/shared-types'
import { usePanelCapabilities } from '../../lib/capabilities-context.ts'
import type { PanelTab } from '../../lib/tabs.ts'
import { formatRelative } from '../../lib/format.ts'
import { overviewHealth } from '../../lib/health.ts'
import { usePeek } from '../../lib/peek-context.tsx'
import { HubPowerButton } from '../hub-power-button.tsx'
import { HarnessPairDialog } from '../harness-pair-dialog.tsx'
import { ActiveAdaptersCard, ActiveClientsCard } from '../overview-connections.tsx'
import { HealthTiles } from '../overview-health.tsx'
import { PairClientDialog } from '../pair-client-dialog.tsx'
import { View } from '../shell/view.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge, type StatusTone } from '@clara/ui/patterns/status-badge'
import { CardLink } from '../panel-widgets.tsx'
import { Heading, List, ListItem, Text } from '@clara/ui/components/typography'

const EVENT_TONE: Record<PanelEvent['level'], StatusTone> = {
  info: 'neutral',
  warn: 'warning',
  error: 'danger',
}

export function OverviewView({
  snapshot,
  now,
  onChanged,
  onSelect,
  onLogout,
}: {
  snapshot: PanelSnapshot
  now: number
  onChanged: () => void
  onSelect: (tab: PanelTab) => void
  onLogout: () => void
}) {
  const { embedded } = usePanelCapabilities()
  const health = overviewHealth(snapshot)
  const [powerError, setPowerError] = useState<string>()
  const [pairClientOpen, setPairClientOpen] = useState(false)
  const [pairHarnessOpen, setPairHarnessOpen] = useState(false)
  const { redact } = usePeek()
  const browserClients = snapshot.clients.filter((client) => client.kind !== 'adapter')
  const adapterClients = snapshot.clients.filter((client) => client.kind === 'adapter')

  return (
    <View
      id="overview"
      kicker="Hub"
      title="Overview"
      description="Live state of the hub, its devices, and the connections paired clients use."
      actions={
        embedded ? (
          <Button type="button" variant="outline" onClick={onLogout}>
            <SignOutIcon className="size-3.5" aria-hidden="true" />
            Sign out
          </Button>
        ) : (
          <HubPowerButton
            stopped={snapshot.agent.stopped}
            onChanged={onChanged}
            onError={setPowerError}
          />
        )
      }
    >
      {powerError ? <Notice tone="danger">{redact(powerError)}</Notice> : null}

      <HealthTiles items={health} onSelect={onSelect} />

      <div className="grid items-stretch gap-3 md:grid-cols-2">
        <ActiveClientsCard
          clients={browserClients}
          devices={snapshot.devices}
          now={now}
          onOpen={() => onSelect('clients')}
          onPair={() => setPairClientOpen(true)}
        />
        <ActiveAdaptersCard
          clients={adapterClients}
          harnesses={snapshot.harnesses}
          now={now}
          onOpen={() => onSelect('devices')}
          onPair={() => setPairHarnessOpen(true)}
        />
      </div>

      <RecentActivity events={snapshot.events} now={now} onOpen={() => onSelect('logs')} />

      <PairClientDialog
        open={pairClientOpen}
        snapshot={snapshot}
        now={now}
        onChanged={onChanged}
        onClose={() => setPairClientOpen(false)}
      />
      <HarnessPairDialog
        open={pairHarnessOpen}
        snapshot={snapshot}
        now={now}
        onChanged={onChanged}
        onClose={() => setPairHarnessOpen(false)}
      />
    </View>
  )
}

function RecentActivity({
  events,
  now,
  onOpen,
}: {
  events: PanelEvent[]
  now: number
  onOpen: () => void
}) {
  const { redact } = usePeek()
  const recent = [...events].reverse().slice(0, 5)

  return (
    <Card asChild>
      <section aria-labelledby="overview-activity-title">
        <CardHeader className="flex items-center justify-between gap-2">
          <div>
            <Heading
              level={2}
              id="overview-activity-title"
              variant="body"
              className="leading-normal"
            >
              Recent activity
            </Heading>
            <Text variant="caption" tone="muted">
              In-memory events since the hub service started
            </Text>
          </div>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <EmptyState>No activity has been recorded yet.</EmptyState>
          ) : (
            <List ordered plain className="panel-mini-list">
              {recent.map((event, index) => (
                <ListItem key={`${event.at}:${index}`} className="panel-mini-row">
                  <StatusBadge tone={EVENT_TONE[event.level]}>{event.level}</StatusBadge>
                  <span className="min-w-0 flex-1 break-words">{redact(event.message)}</span>
                  <time className="panel-mini-time" dateTime={event.at}>
                    {formatRelative(event.at, now)}
                  </time>
                </ListItem>
              ))}
            </List>
          )}
        </CardContent>
        <CardLink onClick={onOpen}>View all</CardLink>
      </section>
    </Card>
  )
}
