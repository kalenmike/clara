import { HardDriveIcon } from '@phosphor-icons/react'
import type { PanelStorageEntry } from '@clara/shared-types'
import { formatBytes, formatRelative, formatTimestamp, healthLabel } from '../lib/format.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { storageHealth, type HealthTone } from '../lib/health.ts'
import { StatusBadge, type StatusTone } from '@clara/ui/patterns/status-badge'
import { SectionCard } from '@clara/ui/patterns/section-card'

const SUMMARY_TONE: Record<HealthTone, StatusTone> = {
  ok: 'success',
  warn: 'warning',
  bad: 'danger',
  idle: 'neutral',
}

export function StorageCard({ storage, now }: { storage: PanelStorageEntry[]; now: number }) {
  const summary = storageHealth(storage)
  const { masked, redact } = usePeek()
  return (
    <SectionCard
      as="section"
      title="Storage"
      description="Files the hub service reads and writes, never their contents"
      icon={<HardDriveIcon className="size-4" aria-hidden="true" />}
      action={
        <span title={summary.title}>
          <StatusBadge tone={SUMMARY_TONE[summary.tone]}>{summary.label}</StatusBadge>
        </span>
      }
    >
      <div className="space-y-1">
        <ul className="divide-y divide-border">
          {storage.map((entry) => (
            <li key={entry.key} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{entry.label}</span>
                    <StatusBadge tone={toneFor(entry.status)}>
                      {healthLabel(entry.status)}
                    </StatusBadge>
                    <span
                      className={`text-[11px] ${entry.readable === false ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}
                    >
                      {entry.readable === false ? 'not readable' : 'readable'} ·{' '}
                      {entry.writable ? 'writable' : 'read-only'}
                    </span>
                  </div>
                  <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">
                    {masked ? PEEK_MASK : entry.path}
                  </p>
                  {entry.detail ? (
                    <p className={`mt-1 text-xs ${detailClass(entry.status)}`}>
                      {redact(entry.detail)}
                    </p>
                  ) : null}
                  {entry.sync ? (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {entry.sync.namespaces} namespace(s) · {entry.sync.liveEntries} synced
                      value(s) · {entry.sync.tombstones} tombstone(s) ·{' '}
                      {formatBytes(entry.sync.bytes)} of sync data
                    </p>
                  ) : null}
                </div>
                <div className="shrink-0 text-right text-[11px] text-muted-foreground">
                  {entry.schemaVersion !== undefined ? (
                    <div className="font-mono">schema v{entry.schemaVersion}</div>
                  ) : null}
                  {entry.mode ? <div className="font-mono">mode {entry.mode}</div> : null}
                  {entry.bytes !== undefined ? <div>{formatBytes(entry.bytes)}</div> : null}
                  {entry.modifiedAt ? (
                    <div title={formatTimestamp(entry.modifiedAt)}>
                      {formatRelative(entry.modifiedAt, now)}
                    </div>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  )
}

function toneFor(status: PanelStorageEntry['status']): StatusTone {
  switch (status) {
    case 'ok':
      return 'success'
    case 'warn':
      return 'warning'
    case 'error':
      return 'danger'
    default:
      return 'neutral'
  }
}

function detailClass(status: PanelStorageEntry['status']): string {
  switch (status) {
    case 'error':
      return 'text-red-700 dark:text-red-300'
    case 'warn':
      return 'text-amber-700 dark:text-amber-300'
    default:
      return 'text-muted-foreground'
  }
}
