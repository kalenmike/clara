import { harnessHostSummary, type PanelSnapshot } from '@clara/shared-types'
import { findFeature } from '../../lib/feature-control.ts'
import { harnessState } from '../../lib/harness-state.ts'
import { useHarnessPairing } from '../../lib/use-harness-pairing.ts'
import { HarnessPairContent, HarnessPairFooter } from '../harness-pair-views.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Heading, List, ListItem, Text } from '@clara/ui/components/typography'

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
  const states = activeHarnesses.map((harness) => ({
    harness,
    state: harnessState(harness, true),
  }))
  const online = states.filter(({ state }) => state.key === 'online').length
  const hasError = states.some(({ state }) => state.tone === 'danger')

  return (
    <div className="space-y-4">
      <div>
        <Heading level={3} variant="body" className="leading-normal">
          Connect a harness
        </Heading>
        <Text variant="caption" tone="muted" className="mt-1">
          A harness is the coding agent that does the work, such as Claude Code. Clara installs a
          small adapter next to it so the two can talk.
        </Text>
      </div>

      {!feature.desired ? (
        <Notice>Harness access is off. Turn it on before pairing an adapter.</Notice>
      ) : null}

      {activeHarnesses.length > 0 ? (
        <div className="rounded-popover border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
          <div className="flex flex-wrap items-center gap-2">
            <Text variant="caption" weight="semibold">
              Paired harnesses
            </Text>
            <StatusBadge tone={hasError ? 'danger' : online > 0 ? 'success' : 'warning'}>
              {online} of {activeHarnesses.length} online
            </StatusBadge>
          </div>
          <List plain className="mt-2 space-y-1">
            {states.map(({ harness, state }) => (
              <ListItem key={harness.id} className="flex flex-wrap items-center gap-2">
                <Text as="span" variant="caption" weight="medium">
                  {harness.label}
                </Text>
                {harnessHostSummary(harness.host) ? (
                  <Text as="span" variant="caption" tone="muted">
                    {harnessHostSummary(harness.host)}
                  </Text>
                ) : null}
                <Text as="span" variant="caption" tone="muted">
                  {harness.kind}
                </Text>
                <StatusBadge tone={state.tone}>
                  {state.key === 'online'
                    ? 'Online'
                    : state.key === 'error'
                      ? 'Error'
                      : state.key === 'starting'
                        ? 'Starting…'
                        : state.key === 'stopping'
                          ? 'Stopping…'
                          : state.key === 'offline'
                            ? 'Offline'
                            : 'Paired · Offline'}
                </StatusBadge>
              </ListItem>
            ))}
          </List>
          {online === 0 ? (
            <Text variant="caption" className="mt-2 text-amber-800 dark:text-amber-300">
              The adapter is paired but not online. Start the adapter service on the harness
              machine. You can continue and fix it later.
            </Text>
          ) : null}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-popover border border-border">
        <div className="panel-setup-body">
          <HarnessPairContent flow={flow} now={now} />
        </div>
        <HarnessPairFooter flow={flow} />
      </div>
    </div>
  )
}
