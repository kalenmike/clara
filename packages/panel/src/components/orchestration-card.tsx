import { useState } from 'react'
import { FlowArrowIcon } from '@phosphor-icons/react'
import type {
  PanelHarness,
  PanelOrchestrationControl,
  PanelOrchestrationState,
  PanelRoutingControl,
} from '@clara/shared-types'
import { getPanelHubClient } from '../lib/hub-api.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { RoutingSettingsCard } from './routing-settings-card.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Toggle, type ToggleState } from './panel-widgets.tsx'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { InlineCode, Text } from '@clara/ui/components/typography'

const STATE_LABELS: Record<PanelOrchestrationState, string> = {
  local: 'Running locally',
  container: 'Running in Docker',
  external: 'Running externally',
  stopped: 'Stopped',
  unresponsive: 'Not responding',
  foreign: 'Port in use',
}

/**
 * The orchestration service owns package runs and the worker sessions that
 * appear separately in Clara. The panel can start and stop a local instance;
 * container and external instances stay under their own management.
 */
export function OrchestrationCard({
  orchestration,
  routing,
  harnesses,
  onChanged,
}: {
  orchestration: PanelOrchestrationControl
  routing?: PanelRoutingControl
  harnesses: PanelHarness[]
  onChanged: () => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const { redact } = usePeek()

  const managedElsewhere = orchestration.state === 'container' || orchestration.state === 'external'
  const update = async () => {
    setPending(true)
    setError(undefined)
    try {
      await getPanelHubClient().orchestration.update({ enabled: !orchestration.effective })
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(false)
    }
  }

  const toggleState: ToggleState = pending ? 'pending' : orchestration.effective ? 'on' : 'off'
  const tone = orchestration.effective
    ? 'success'
    : orchestration.state === 'foreign' || orchestration.state === 'unresponsive'
      ? 'danger'
      : 'neutral'
  const message = error ?? orchestration.error

  return (
    <SectionCard
      as="section"
      title="Orchestration"
      description="Package runs, worker sessions, and result delivery"
      icon={<FlowArrowIcon className="size-4" aria-hidden="true" />}
      action={
        <StatusBadge tone={tone}>
          {orchestration.effective ? 'On' : STATE_LABELS[orchestration.state]}
        </StatusBadge>
      }
      control={
        <Toggle
          checked={orchestration.effective}
          onChange={() => void update()}
          label={`Orchestration: ${orchestration.effective ? 'on' : 'off'}`}
          state={toggleState}
          disabled={pending || managedElsewhere}
        />
      }
      notice={
        message ? (
          <div className="px-4 pt-3">
            <Notice tone="danger">{redact(message)}</Notice>
          </div>
        ) : null
      }
    >
      <div className="space-y-1">
        <Text variant="caption" tone="muted">
          When on, the hub service keeps a local orchestration service running at{' '}
          <InlineCode className="break-all">{orchestration.url}</InlineCode>. Worker sessions are
          grouped separately in Clara and their pushes stay quiet.
        </Text>

        <Text variant="caption" tone="muted" className="pt-2">
          {managedElsewhere
            ? 'This instance was not started from the panel. Stop it with the command that started it.'
            : `State: ${STATE_LABELS[orchestration.state]}. Turning it off stops only a local instance started from this data directory.`}
        </Text>

        {orchestration.effective && routing ? (
          <RoutingSettingsCard
            routing={routing}
            harnesses={harnesses}
            onChanged={onChanged}
            embedded
          />
        ) : null}
      </div>
    </SectionCard>
  )
}
