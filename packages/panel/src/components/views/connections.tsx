import type { PanelSnapshot } from '@clara/shared-types'
import { CaseSettingsCard } from '../case-settings-card.tsx'
import { ClientSyncCard } from '../client-sync-card.tsx'
import { HistoryCard } from '../history-card.tsx'
import { RoutingSettingsCard } from '../routing-settings-card.tsx'
import { OrchestrationCard } from '../orchestration-card.tsx'
import { LocalCard, PushCard, RelayCard } from '../overview-cards.tsx'
import { StorageCard } from '../storage-list.tsx'
import { TrafficCard } from '../traffic-card.tsx'
import { View } from '../shell/view.tsx'
import { readHistoryPolicy, readHistorySetting } from '../../lib/history-setting.ts'

export function ConnectionsView({
  snapshot,
  now,
  onChanged,
}: {
  snapshot: PanelSnapshot
  now: number
  onChanged: () => void
}) {
  const localSessions = snapshot.clients.filter(
    (client) => client.transport === 'local' && client.kind === 'device'
  ).length

  return (
    <View
      id="connections"
      kicker="Transports"
      title="Connections"
      description="Loopback, relay, push, orchestration, client sync, thread history, traffic, cases, routing, and storage. Each switch saves immediately."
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
        <HistoryCard
          history={readHistorySetting(snapshot.controls)}
          policy={readHistoryPolicy(snapshot.controls)}
          onChanged={onChanged}
        />
        <OrchestrationCard orchestration={snapshot.controls.orchestration} onChanged={onChanged} />
      </div>
      <TrafficCard
        traffic={snapshot.traffic}
        monitoring={snapshot.controls.monitoring}
        onChanged={onChanged}
        now={now}
      />
      {snapshot.controls.cases ? (
        <CaseSettingsCard
          cases={snapshot.controls.cases}
          harnesses={snapshot.harnesses}
          onChanged={onChanged}
        />
      ) : null}
      {snapshot.controls.routing ? (
        <RoutingSettingsCard
          routing={snapshot.controls.routing}
          harnesses={snapshot.harnesses}
          onChanged={onChanged}
        />
      ) : null}
      <StorageCard storage={snapshot.storage} now={now} />
    </View>
  )
}
