import type { PanelSnapshot } from '@clara/shared-types'
import { CaseSettingsCard } from '../case-settings-card.tsx'
import { HistoryCard } from '../history-card.tsx'
import { OrchestrationCard } from '../orchestration-card.tsx'
import { View } from '../shell/view.tsx'
import { readHistoryPolicy, readHistorySetting } from '../../lib/history-setting.ts'

export function PluginsView({
  snapshot,
  onChanged,
}: {
  snapshot: PanelSnapshot
  now: number
  onChanged: () => void
}) {
  return (
    <View
      id="plugins"
      kicker="Extensions"
      title="Plugins"
      description="Optional orchestration, engine routing, case management, and retained thread history. Each feature saves immediately."
    >
      <div className="grid items-start gap-3">
        <OrchestrationCard
          orchestration={snapshot.controls.orchestration}
          routing={snapshot.controls.routing}
          harnesses={snapshot.harnesses}
          onChanged={onChanged}
        />
        {snapshot.controls.cases ? (
          <CaseSettingsCard
            cases={snapshot.controls.cases}
            harnesses={snapshot.harnesses}
            onChanged={onChanged}
          />
        ) : null}
        <HistoryCard
          history={readHistorySetting(snapshot.controls)}
          policy={readHistoryPolicy(snapshot.controls)}
          onChanged={onChanged}
        />
      </div>
    </View>
  )
}
