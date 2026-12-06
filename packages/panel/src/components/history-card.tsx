import { useState } from 'react'
import { ArchiveBoxIcon } from '@phosphor-icons/react'
import type { PanelHistoryControl } from '@clara/shared-types'
import { postPanel } from '../lib/panel-api.ts'
import { usePeek } from '../lib/peek-context.tsx'
import {
  Badge,
  CardBody,
  CollapsibleCard,
  Notice,
  Toggle,
  type ToggleState,
} from './primitives.tsx'

/**
 * Retained history is global to the hub. Turning it on captures completed and
 * running thread transcripts locally; turning it off stops new captures but
 * leaves existing transcripts until the owner deletes them.
 */
export function HistoryCard({
  history,
  onChanged,
  defaultExpanded = false,
}: {
  history: PanelHistoryControl
  onChanged: () => void
  defaultExpanded?: boolean
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const { redact } = usePeek()

  const update = async (next: boolean) => {
    setPending(true)
    setError(undefined)
    try {
      await postPanel('/panel/api/v1/history', { enabled: next })
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(false)
    }
  }

  const toggleState: ToggleState = pending ? 'pending' : history.enabled ? 'on' : 'off'

  return (
    <CollapsibleCard
      title="Retained history"
      description="Keep thread transcripts on this hub"
      icon={<ArchiveBoxIcon className="size-4" aria-hidden="true" />}
      defaultExpanded={defaultExpanded}
      action={
        <Badge tone={history.enabled ? 'success' : 'neutral'}>
          {history.enabled ? 'On' : 'Off'}
        </Badge>
      }
      control={
        <Toggle
          checked={history.enabled}
          onChange={() => void update(!history.enabled)}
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
          The hub stores transcripts in its local history database so a thread can still be reviewed
          after its adapter is gone. Exports are written as compressed NDJSON files under the hub
          data directory.
        </p>
        <p className="pt-2 text-[11px] text-muted-foreground">
          Turning this off stops new captures. Existing transcripts stay until they are deleted, and
          the export action always asks before clearing message rows.
        </p>
      </CardBody>
    </CollapsibleCard>
  )
}
