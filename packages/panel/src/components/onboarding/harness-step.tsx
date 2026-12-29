import { harnessHostSummary, type PanelSnapshot } from '@clara/shared-types'
import { findFeature } from '../../lib/feature-control.ts'
import { useHarnessPairing } from '../../lib/use-harness-pairing.ts'
import { HarnessPairContent, HarnessPairFooter } from '../harness-pair-views.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'

export function HarnessStep({
  snapshot,
  now,
  onChanged,
}: {
  snapshot: PanelSnapshot
  now: number
  onChanged: () => void
}) {
  const feature = findFeature(snapshot.controls, 'opencode')
  const flow = useHarnessPairing({
    open: true,
    snapshot,
    now,
    onChanged,
    guided: true,
  })
  const activeHarnesses = snapshot.harnesses.filter((harness) => !harness.forgottenAt)
  const online = activeHarnesses.filter((harness) => harness.online).length

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">Connect a harness</h3>
        <p className="text-muted-foreground mt-1 text-xs">
          A harness is the coding agent that does the work, such as Claude Code. Clara installs a
          small adapter next to it so the two can talk.
        </p>
      </div>

      {!feature.desired ? (
        <Notice>
          Harness access is off. Turn it on from the Harness view before pairing an adapter.
        </Notice>
      ) : null}

      {activeHarnesses.length > 0 ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold">Paired harnesses</p>
            <StatusBadge tone={online > 0 ? 'success' : 'warning'}>
              {online} of {activeHarnesses.length} online
            </StatusBadge>
          </div>
          <ul className="mt-2 space-y-1">
            {activeHarnesses.map((harness) => (
              <li key={harness.id} className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="font-medium">{harness.label}</span>
                {harnessHostSummary(harness.host) ? (
                  <span className="text-muted-foreground">{harnessHostSummary(harness.host)}</span>
                ) : null}
                <span className="text-muted-foreground">{harness.kind}</span>
                <StatusBadge tone={harness.online ? 'success' : 'warning'}>
                  {harness.online ? 'Online' : 'Paired · Offline'}
                </StatusBadge>
              </li>
            ))}
          </ul>
          {online === 0 ? (
            <p className="mt-2 text-[11px] text-amber-800 dark:text-amber-300">
              The adapter is paired but not online. Start the adapter service on the harness
              machine. You can continue and fix it later.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-lg border border-border">
        <div className="panel-setup-body">
          <HarnessPairContent flow={flow} now={now} />
        </div>
        <HarnessPairFooter flow={flow} />
      </div>
    </div>
  )
}
