import { useState, type FormEvent } from 'react'
import { ArchiveBoxIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import {
  useHistoryPolicy,
  useHistorySetting,
  type PanelHistoryPolicy,
  type PanelHistorySetting,
} from '../lib/history-setting.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { ConfirmDialog } from '@clara/ui/patterns/confirm-dialog'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Toggle, type ToggleState } from './panel-widgets.tsx'
import { SectionCard } from '@clara/ui/patterns/section-card'

const DEFAULT_POLICY: PanelHistoryPolicy = { archiveSealDays: 30, retentionDays: 0 }

/**
 * Retained history is global to the hub and off by default. Turning it on
 * records thread transcripts locally and makes transcript reads come from the
 * hub; turning it off stops new captures. Archive sealing, retention, and clear
 * controls stay here in hub settings rather than in a second thread list.
 */
export function HistoryCard({
  history,
  policy = DEFAULT_POLICY,
  onChanged,
}: {
  history: PanelHistorySetting
  policy?: PanelHistoryPolicy
  onChanged: () => void
}) {
  const toggleState = useHistorySetting(history, onChanged)
  const policyState = useHistoryPolicy(policy, onChanged)
  const [confirmClear, setConfirmClear] = useState(false)
  const { redact } = usePeek()
  const pending = toggleState.pending || policyState.pending !== undefined
  const error = toggleState.error ?? policyState.error
  const state: ToggleState = toggleState.pending ? 'pending' : history.enabled ? 'on' : 'off'

  const submitPolicy = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const archiveSealDays = Number(form.get('archiveSealDays'))
    const retentionDays = Number(form.get('retentionDays'))
    if (!Number.isInteger(archiveSealDays) || archiveSealDays < 0) return
    if (!Number.isInteger(retentionDays) || retentionDays < 0) return
    policyState.save({ archiveSealDays, retentionDays })
  }

  return (
    <SectionCard
      as="section"
      title="Retained thread history"
      description="Record thread transcripts on this hub"
      icon={<ArchiveBoxIcon className="size-4" aria-hidden="true" />}
      action={
        <StatusBadge tone={history.enabled ? 'success' : 'neutral'}>
          {history.enabled ? 'On' : 'Off'}
        </StatusBadge>
      }
      control={
        <Toggle
          checked={history.enabled}
          onChange={toggleState.toggle}
          label={`Retained thread history: ${history.enabled ? 'on' : 'off'}`}
          state={state}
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
      <div className="space-y-1">
        <Text variant="caption" tone="muted">
          When enabled, the hub records thread transcripts locally and transcript reads come from
          the hub instead of the adapter. Off by default; turning it off stops new captures without
          deleting existing transcripts.
        </Text>

        {history.enabled ? (
          <form
            className="mt-2 flex flex-wrap items-end gap-3 rounded-popover border border-border px-2.5 py-2"
            onSubmit={submitPolicy}
          >
            <Label
              variant="caption"
              className="block min-w-32 flex-1 space-y-1 leading-normal font-normal"
            >
              <Text as="span" variant="inherit" weight="medium" className="block">
                Seal archived after (days)
              </Text>
              <Input
                name="archiveSealDays"
                type="number"
                min={0}
                step={1}
                defaultValue={policy.archiveSealDays}
                aria-label="Seal archived history after days"
                disabled={pending}
              />
              <Text as="span" variant="caption" tone="muted" className="block">
                0 disables sealing.
              </Text>
            </Label>
            <Label
              variant="caption"
              className="block min-w-32 flex-1 space-y-1 leading-normal font-normal"
            >
              <Text as="span" variant="inherit" weight="medium" className="block">
                Retain history for (days)
              </Text>
              <Input
                name="retentionDays"
                type="number"
                min={0}
                step={1}
                defaultValue={policy.retentionDays}
                aria-label="Retain saved history for days"
                disabled={pending}
              />
              <Text as="span" variant="caption" tone="muted" className="block">
                0 keeps history.
              </Text>
            </Label>
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" variant="outline" disabled={pending}>
                {policyState.pending === 'save' ? 'Saving…' : 'Save policy'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => setConfirmClear(true)}
              >
                Clear all saved history
              </Button>
            </div>
          </form>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirmClear}
        title="Clear all saved history?"
        description="This permanently deletes every saved transcript on this hub. Live threads are not affected."
        confirmLabel="Clear history"
        pendingLabel="Clearing…"
        pending={policyState.pending === 'clear'}
        danger
        onOpenChange={setConfirmClear}
        onConfirm={() => policyState.clearAll(() => setConfirmClear(false))}
      />
    </SectionCard>
  )
}
