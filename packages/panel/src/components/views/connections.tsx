import type { PanelSnapshot } from '@clara/shared-types'
import { ClientSyncCard } from '../client-sync-card.tsx'
import { LocalCard, PushCard, RelayCard } from '../overview-cards.tsx'
import { ServicesCard } from '../services-card.tsx'
import { StorageCard } from '../storage-list.tsx'
import { TrafficCard } from '../traffic-card.tsx'
import { View } from '../shell/view.tsx'

export function ConnectionsView({
  snapshot,
  now,
  onChanged,
  active = true,
}: {
  snapshot: PanelSnapshot
  now: number
  onChanged: () => void
  active?: boolean
}) {
  const localSessions = snapshot.clients.filter(
    (client) => client.transport === 'local' && client.kind === 'device'
  ).length

  return (
    <View
      id="connections"
      kicker="Transports"
      title="Connections"
      description="Loopback, relay, push, client sync, traffic, and storage. Each switch saves immediately."
    >
      <div className="grid items-start gap-3 md:grid-cols-2">
        <LocalCard
          local={snapshot.local}
          config={snapshot.config}
          sessions={localSessions}
          controls={snapshot.controls}
          onChanged={onChanged}
        />
        <RelayCard
          relay={snapshot.relay}
          controls={snapshot.controls}
          onChanged={onChanged}
          now={now}
        />
        <PushCard push={snapshot.push} controls={snapshot.controls} onChanged={onChanged} />
        <ClientSyncCard sync={snapshot.controls.sync} onChanged={onChanged} />
      </div>
      <ServicesCard active={active} onChanged={onChanged} />
      <TrafficCard
        traffic={snapshot.traffic}
        monitoring={snapshot.controls.monitoring}
        onChanged={onChanged}
        now={now}
      />
      <StorageCard storage={snapshot.storage} now={now} />
    </View>
  )
}
