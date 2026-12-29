import { ScrollIcon } from '@phosphor-icons/react'
import type { PanelEvent } from '@clara/shared-types'
import { formatRelative, formatTimestamp } from '../lib/format.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { StatusBadge, type StatusTone } from '@clara/ui/patterns/status-badge'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { List, ListItem, Text } from '@clara/ui/components/typography'

export function EventsCard({ events, now }: { events: PanelEvent[]; now: number }) {
  const newestFirst = [...events].reverse()
  const { redact } = usePeek()
  return (
    <SectionCard
      as="section"
      title="Recent events"
      description="In-memory events since this hub service started"
      icon={<ScrollIcon className="size-4" aria-hidden="true" />}
      action={<StatusBadge tone="neutral">{events.length}</StatusBadge>}
    >
      <div className="space-y-1">
        {newestFirst.length === 0 ? (
          <EmptyState>No events have been recorded yet.</EmptyState>
        ) : (
          <List ordered plain className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {newestFirst.map((event, index) => (
              <ListItem
                key={`${event.at}:${index}`}
                className="flex items-start gap-2 rounded-popover border border-border px-2.5 py-2"
              >
                <StatusBadge tone={toneFor(event.level)}>{event.level}</StatusBadge>
                <Text as="span" variant="caption" className="min-w-0 flex-1 break-words">
                  {redact(event.message)}
                </Text>
                <time className="shrink-0" dateTime={event.at} title={formatTimestamp(event.at)}>
                  <Text as="span" variant="micro" tone="muted">
                    {formatRelative(event.at, now)}
                  </Text>
                </time>
              </ListItem>
            ))}
          </List>
        )}
        <Text variant="caption" tone="muted" className="pt-2">
          The systemd journal keeps the durable log.
        </Text>
      </div>
    </SectionCard>
  )
}

function toneFor(level: PanelEvent['level']): StatusTone {
  switch (level) {
    case 'error':
      return 'danger'
    case 'warn':
      return 'warning'
    default:
      return 'neutral'
  }
}
