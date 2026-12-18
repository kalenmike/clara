import { ArchiveBoxIcon } from '@phosphor-icons/react'
import { useHistorySetting, type PanelHistorySetting } from '../lib/history-setting.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { Badge, CardBody, PanelCard, Notice, Toggle, type ToggleState } from './primitives.tsx'

/**
 * Retained history is global to the hub and off by default. Turning it on
 * records thread transcripts locally and makes transcript reads come from the
 * hub; turning it off stops new captures.
 */
export function HistoryCard({
  history,
  onChanged,
}: {
  history: PanelHistorySetting
  onChanged: () => void
}) {
  const { pending, error, toggle } = useHistorySetting(history, onChanged)
  const { redact } = usePeek()
  const toggleState: ToggleState = pending ? 'pending' : history.enabled ? 'on' : 'off'

  return (
    <PanelCard
      title="Retained thread history"
      description="Record thread transcripts on this hub"
      icon={<ArchiveBoxIcon className="size-4" aria-hidden="true" />}
      action={
        <Badge tone={history.enabled ? 'success' : 'neutral'}>
          {history.enabled ? 'On' : 'Off'}
        </Badge>
      }
      control={
        <Toggle
          checked={history.enabled}
          onChange={toggle}
          label={`Retained thread history: ${history.enabled ? 'on' : 'off'}`}
          state={toggleState}
          disabled={pending}
        />
      }
      notice={
        error ? (
          <div className="px-4 pt-3">
            <Notice tone="danger">{redact(error)}</Notice>
          </div>
        ) : null
      }
    >
      <CardBody>
        <p className="text-xs text-muted-foreground">
          When enabled, the hub records thread transcripts locally and transcript reads come from
          the hub instead of the adapter. Off by default; turning it off stops new captures without
          deleting existing transcripts.
        </p>
      </CardBody>
    </PanelCard>
  )
}
