import {
  WarningIcon,
  CheckCircleIcon,
  CaretRightIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Card } from '@clara/ui/components/card'
import type { PanelEvent } from '@clara/shared-types'
import type { PanelNotification } from '../../lib/notifications.ts'
import { usePeek } from '../../lib/peek-context.tsx'
import { EventsCard } from '../events-list.tsx'
import { View } from '../shell/view.tsx'
import { List, ListItem, Text } from '@clara/ui/components/typography'

/**
 * The panel's single place for problems and history. Every notification opens
 * the view that owns the fix; the events list below is the in-memory log.
 */
export function LogsView({
  notifications,
  events,
  now,
  onSelect,
}: {
  notifications: PanelNotification[]
  events: PanelEvent[]
  now: number
  onSelect: (target: PanelNotification['target']) => void
}) {
  const { redact } = usePeek()

  return (
    <View id="logs" title="Logs">
      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {notifications.length === 0 ? (
          <Card className="flex flex-col items-center gap-2 p-6 text-center">
            <CheckCircleIcon
              className="size-5 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <Text variant="body" weight="medium">
              No notifications
            </Text>
            <Text variant="caption" tone="muted">
              The hub and its connections are healthy.
            </Text>
          </Card>
        ) : (
          <List plain className="panel-notification-list" aria-label="Current notifications">
            {notifications.map((item) => {
              const Icon = item.tone === 'error' ? WarningCircleIcon : WarningIcon
              return (
                <ListItem key={item.id}>
                  <Button
                    type="button"
                    variant="ghost"
                    className={`panel-notification ${item.tone} h-auto justify-start font-normal whitespace-normal focus-visible:ring-0 active:translate-y-0`}
                    onClick={() => onSelect(item.target)}
                    title={`${item.title}. ${item.action}.`}
                  >
                    <span className="panel-notification-icon" aria-hidden="true">
                      <Icon className="size-4" />
                    </span>
                    <span className="panel-notification-copy">
                      <span className="panel-notification-head">
                        <Text
                          as="span"
                          variant="body"
                          weight="semibold"
                          className="panel-notification-title"
                        >
                          <span className="sr-only">
                            {item.tone === 'error' ? 'Error: ' : 'Warning: '}
                          </span>
                          {item.title}
                        </Text>
                      </span>
                      {item.detail ? (
                        <Text
                          as="span"
                          variant="caption"
                          tone="muted"
                          className="panel-notification-detail"
                        >
                          {redact(item.detail)}
                        </Text>
                      ) : null}
                    </span>
                    <Text
                      as="span"
                      variant="caption"
                      weight="semibold"
                      tone="primary"
                      className="panel-notification-action"
                    >
                      {item.action}
                      <CaretRightIcon className="size-3.5" aria-hidden="true" />
                    </Text>
                  </Button>
                </ListItem>
              )
            })}
          </List>
        )}
        <EventsCard events={events} now={now} />
      </div>
    </View>
  )
}
