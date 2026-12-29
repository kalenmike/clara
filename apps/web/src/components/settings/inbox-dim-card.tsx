import { TrayIcon } from '@phosphor-icons/react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import {
  INBOX_DIM_DURATIONS_MS,
  inboxDimDurationLabel,
  parseInboxDimDuration,
} from '@/features/threads/inbox-dim'
import { useInboxDimDuration } from '@/features/threads/use-inbox-dim'

export function InboxDimCard() {
  const { durationMs, setDurationMs } = useInboxDimDuration()

  return (
    <Card id="setting-inbox-dimming">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <TrayIcon className="size-4" /> Inbox dimming
        </CardTitle>
        <CardDescription>
          Fade older Inbox threads in the sidebar. This changes only how they appear; threads are
          not snoozed or archived.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="inbox-dim-duration">Dim Inbox threads after</Label>
          <Select
            value={String(durationMs)}
            onValueChange={(value) => {
              const next = parseInboxDimDuration(value)
              if (next !== null) setDurationMs(next)
            }}
          >
            <SelectTrigger
              id="inbox-dim-duration"
              className="w-full sm:w-72"
              aria-label="Dim Inbox threads after"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">{inboxDimDurationLabel(0)}</SelectItem>
              {INBOX_DIM_DURATIONS_MS.map((duration) => (
                <SelectItem key={duration} value={String(duration)}>
                  {inboxDimDurationLabel(duration)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Text variant="caption" tone="muted">
          When preference sync is on, this choice follows you to your other clients.
        </Text>
      </CardContent>
    </Card>
  )
}
