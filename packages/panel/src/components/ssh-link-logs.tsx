import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowsClockwiseIcon, CircleNotchIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import type {
  PanelSshLink,
  PanelSshLinkLogEntry,
  PanelSshLinkLogsResponse,
  PanelSshLinkLogSource,
} from '@clara/shared-types'
import { formatTimestamp } from '../lib/format.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { fetchSshLinkLogs } from '../lib/ssh-links.ts'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { Notice } from '@clara/ui/patterns/notice'

const LOG_LIMIT = 200

export function SshLinkLogs({ link }: { link: PanelSshLink }) {
  const { redact } = usePeek()
  const [source, setSource] = useState<PanelSshLinkLogSource>('link')
  const [harnessId, setHarnessId] = useState('')
  const [data, setData] = useState<PanelSshLinkLogsResponse>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const requestSeq = useRef(0)

  const adapters = link.adapters
  const selectedHarnessId = adapters.some((adapter) => adapter.harnessId === harnessId)
    ? harnessId
    : (adapters[0]?.harnessId ?? '')
  const adapterSelected = source === 'adapter' && selectedHarnessId.length > 0

  const load = useCallback(async () => {
    const seq = ++requestSeq.current
    if (source === 'adapter' && !selectedHarnessId) {
      setData(undefined)
      setError(undefined)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(undefined)
    try {
      const next = await fetchSshLinkLogs(link.id, {
        source,
        ...(source === 'adapter' ? { harnessId: selectedHarnessId } : {}),
        limit: LOG_LIMIT,
      })
      if (seq !== requestSeq.current) return
      setData(next)
    } catch (cause) {
      if (seq !== requestSeq.current) return
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [link.id, selectedHarnessId, source])

  useEffect(() => {
    setData(undefined)
    setError(undefined)
    void load()
  }, [load])

  useEffect(
    () => () => {
      requestSeq.current += 1
    },
    []
  )

  const entries = data ? data.entries.slice(-LOG_LIMIT) : []

  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-2.5">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-[10px] font-medium text-muted-foreground uppercase">
          Source
          <Select
            value={source}
            onValueChange={(value) => {
              if (value === 'link' || value === 'adapter') setSource(value)
            }}
          >
            <SelectTrigger className="h-8 w-32 text-[11px]" aria-label="Log source">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="link">Link</SelectItem>
              <SelectItem value="adapter">Adapter</SelectItem>
            </SelectContent>
          </Select>
        </label>
        {source === 'adapter' && adapters.length > 0 ? (
          <label className="grid gap-1 text-[10px] font-medium text-muted-foreground uppercase">
            Adapter
            <Select value={selectedHarnessId} onValueChange={(value) => setHarnessId(value)}>
              <SelectTrigger className="h-8 min-w-40 text-[11px]" aria-label="Adapter logs">
                <SelectValue placeholder="Choose an adapter" />
              </SelectTrigger>
              <SelectContent>
                {adapters.map((adapter) => (
                  <SelectItem key={adapter.harnessId} value={adapter.harnessId}>
                    {adapter.label} · {adapter.kind}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="ml-auto h-8"
          onClick={() => void load()}
          disabled={loading || (source === 'adapter' && adapters.length === 0)}
          aria-busy={loading}
        >
          {loading ? (
            <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowsClockwiseIcon className="size-3" aria-hidden="true" />
          )}
          Refresh logs
        </Button>
      </div>

      {source === 'adapter' && adapters.length === 0 ? (
        <EmptyState>
          No adapters are attached to this link. Adapter logs appear after an adapter is paired and
          started through it.
        </EmptyState>
      ) : error ? (
        <Notice tone="danger">{redact(error)}</Notice>
      ) : loading && !data ? (
        <p role="status" className="text-[11px] text-muted-foreground">
          Loading logs…
        </p>
      ) : data && entries.length === 0 ? (
        <EmptyState>No log entries for this source yet.</EmptyState>
      ) : entries.length > 0 ? (
        <>
          {data?.truncated ? (
            <Notice tone="info">Older log entries were omitted by the hub.</Notice>
          ) : null}
          <ol
            className="max-h-64 space-y-1 overflow-y-auto rounded-md border border-border bg-card p-2 font-mono text-[10px] leading-relaxed"
            aria-label={`${source === 'adapter' && adapterSelected ? 'Adapter' : 'Link'} logs for ${link.name}`}
          >
            {entries.map((entry, index) => (
              <LogRow key={`${entry.at}:${index}`} entry={entry} link={link} redact={redact} />
            ))}
          </ol>
          {data?.truncated || entries.length >= LOG_LIMIT ? (
            <p className="text-[10px] text-muted-foreground">
              Showing the latest {entries.length} entries.
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

function LogRow({
  entry,
  link,
  redact,
}: {
  entry: PanelSshLinkLogEntry
  link: PanelSshLink
  redact: (text: string) => string
}) {
  const sourceLabel =
    entry.source === 'link'
      ? 'link'
      : (link.adapters.find((adapter) => adapter.harnessId === entry.harnessId)?.label ??
        entry.harnessId ??
        'adapter')
  return (
    <li className="flex gap-2">
      <time
        className="w-16 shrink-0 text-muted-foreground tabular-nums"
        dateTime={entry.at}
        title={formatTimestamp(entry.at)}
      >
        {formatLogTime(entry.at)}
      </time>
      <span className="w-14 shrink-0 truncate text-muted-foreground" title={sourceLabel}>
        {entry.source}
      </span>
      <span className="min-w-0 flex-1 break-words whitespace-pre-wrap text-foreground">
        {redact(entry.line)}
      </span>
    </li>
  )
}

function formatLogTime(at: string): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleTimeString(undefined, { hour12: false })
}
