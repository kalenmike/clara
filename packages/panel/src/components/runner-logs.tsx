import { useState } from 'react'
import type { ClaraRunnerLogsResponse } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import type { OnDemandEntry } from '../lib/on-demand-cache.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { ListSkeleton } from './list-skeleton.tsx'
import { RefreshButton, Section, Updated } from './runner-details-parts.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { Notice } from '@clara/ui/patterns/notice'
import { List, ListItem, Text } from '@clara/ui/components/typography'

/** Collapsed until asked for, because a log tail is the largest read here. */
export function RunnerLogs({
  logs,
  path,
  now,
  onLoad,
}: {
  logs: OnDemandEntry<ClaraRunnerLogsResponse>
  path: string
  now: number
  onLoad: (options?: { force?: boolean }) => void
}) {
  const { redact } = usePeek()
  const [open, setOpen] = useState(false)
  const { value, error, loadedAt, loading } = logs

  return (
    <Section
      title="Logs"
      action={
        <Text as="span" variant="caption" tone="muted" className="flex items-center gap-1">
          {open && loadedAt !== undefined ? <Updated at={loadedAt} now={now} /> : null}
          {open ? (
            <RefreshButton
              label="Refresh the runner logs"
              loading={loading}
              onClick={() => onLoad({ force: true })}
            />
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="xs"
            aria-expanded={open}
            onClick={() => {
              if (!open) onLoad()
              setOpen(!open)
            }}
          >
            {open ? 'Hide logs' : 'Show logs'}
          </Button>
        </Text>
      }
    >
      {open ? (
        <div className="space-y-2">
          {error !== undefined ? (
            <Notice tone="danger">
              {redact(error instanceof Error ? error.message : String(error))}
            </Notice>
          ) : null}
          {value && value.lines.length > 0 ? (
            <>
              {value.truncated ? <Notice tone="info">Older log lines are left out.</Notice> : null}
              <List
                ordered
                plain
                className="max-h-64 space-y-1 overflow-y-auto rounded-popover border border-border bg-card p-2"
                aria-label="Runner logs"
              >
                {value.lines.map((line, index) => (
                  <ListItem key={`${index}:${line}`} className="break-words whitespace-pre-wrap">
                    <Text as="span" variant="caption" font="mono" className="leading-relaxed">
                      {redact(line)}
                    </Text>
                  </ListItem>
                ))}
              </List>
            </>
          ) : value ? (
            <EmptyState>No runner log lines yet in {redact(path)}.</EmptyState>
          ) : loading ? (
            <ListSkeleton label="Loading runner logs" rows={1} rowClassName="h-64" />
          ) : null}
        </div>
      ) : null}
    </Section>
  )
}
