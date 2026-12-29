import { useMemo, useState } from 'react'
import { ArrowsClockwiseIcon } from '@phosphor-icons/react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { SYNC_INTERVAL_PRESETS_MS, type PanelSyncControl } from '@clara/shared-types'
import { getPanelHubClient } from '../lib/hub-api.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Toggle, type ToggleState } from './panel-widgets.tsx'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'

/**
 * Settings sync is global to the hub: one gate hides the web Sync tab on every
 * paired client, and one cadence controls how often those clients check for
 * changes. Local edits still push immediately.
 */
export function ClientSyncCard({
  sync,
  onChanged,
}: {
  sync: PanelSyncControl
  onChanged: () => void
}) {
  const [pending, setPending] = useState<'toggle' | 'interval'>()
  const [error, setError] = useState<string>()
  const { redact } = usePeek()
  const intervals = useMemo(() => {
    const values = [...SYNC_INTERVAL_PRESETS_MS]
    if (!values.includes(sync.intervalMs)) values.push(sync.intervalMs)
    return values.sort((left, right) => left - right)
  }, [sync.intervalMs])

  const update = async (next: PanelSyncControl, kind: 'toggle' | 'interval') => {
    setPending(kind)
    setError(undefined)
    try {
      await getPanelHubClient().controls.setSync(next)
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
    }
  }

  const toggleState: ToggleState = pending === 'toggle' ? 'pending' : sync.enabled ? 'on' : 'off'

  return (
    <SectionCard
      as="section"
      title="Client sync"
      description="Share non-secret settings between paired clients"
      icon={<ArrowsClockwiseIcon className="size-4" aria-hidden="true" />}
      action={
        <StatusBadge tone={sync.enabled ? 'success' : 'neutral'}>
          {sync.enabled ? 'On' : 'Off'}
        </StatusBadge>
      }
      control={
        <Toggle
          checked={sync.enabled}
          onChange={() => void update({ ...sync, enabled: !sync.enabled }, 'toggle')}
          label={`Client settings sync: ${sync.enabled ? 'on' : 'off'}`}
          state={toggleState}
          disabled={pending !== undefined}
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
          Paired clients check for settings changes at this cadence. A local edit still pushes
          immediately, and clients pull only when the server revision changes.
        </Text>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-popover border border-border px-2.5 py-2">
          <div className="min-w-0">
            <Label htmlFor="client-sync-interval" className="leading-normal">
              Check interval
            </Label>
            <Text variant="caption" tone="muted" className="mt-0.5">
              Applies to every connected client and every new pairing.
            </Text>
          </div>
          <Select
            value={String(sync.intervalMs)}
            onValueChange={(value) =>
              void update({ ...sync, intervalMs: Number(value) }, 'interval')
            }
            disabled={pending !== undefined}
          >
            <SelectTrigger id="client-sync-interval" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {intervals.map((interval) => (
                <SelectItem key={interval} value={String(interval)}>
                  {formatInterval(interval)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Text variant="caption" tone="muted" className="pt-2">
          Turning sync off hides the Sync tab on every client and rejects sync requests. Stored
          per-client choices and the server namespace are kept, so turning it back on resumes where
          it stopped.
        </Text>
      </div>
    </SectionCard>
  )
}

function formatInterval(ms: number): string {
  const totalSeconds = Math.round(ms / 1_000)
  if (totalSeconds < 60) return `${totalSeconds} seconds`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (seconds > 0) return `${minutes}m ${seconds}s`
  return minutes === 1 ? '1 minute' : `${minutes} minutes`
}
