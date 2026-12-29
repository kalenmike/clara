import { AlarmIcon } from '@phosphor-icons/react'
import { SNOOZE_DURATIONS_MS } from '@clara/shared-types'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Label } from '@clara/ui/components/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { toast } from '@clara/ui/components/sonner'
import { Text } from '@clara/ui/components/typography'
import { snoozeDurationLabel } from '@/features/threads/thread-snooze'
import { useSnoozeSettings, useUpdateSnoozeSettings } from '@/features/threads/use-snooze-settings'

export function SnoozeCard() {
  const settings = useSnoozeSettings()
  const update = useUpdateSnoozeSettings()
  const durationMs = update.isPending ? update.variables.durationMs : settings.data?.durationMs

  return (
    <Card id="setting-snooze-time">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <AlarmIcon className="size-4" /> Snooze time
        </CardTitle>
        <CardDescription>
          Choose how long a snoozed thread stays in Snoozed before it returns on its own, marked
          unread.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="snooze-time">Snooze threads for</Label>
          <Select
            value={durationMs === undefined ? '' : String(durationMs)}
            disabled={durationMs === undefined || update.isPending}
            onValueChange={(value) =>
              update.mutate(
                { durationMs: Number(value) },
                { onError: () => toast.error('Could not change the snooze time') }
              )
            }
          >
            <SelectTrigger id="snooze-time" className="w-full sm:w-72" aria-label="Snooze time">
              <SelectValue placeholder={settings.isError ? 'Unavailable' : 'Loading…'} />
            </SelectTrigger>
            <SelectContent>
              {SNOOZE_DURATIONS_MS.map((duration) => (
                <SelectItem key={duration} value={String(duration)}>
                  {snoozeDurationLabel(duration)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Text variant="caption" tone="muted">
          {settings.isError
            ? 'The hub did not return this setting. It may need an update.'
            : 'The hub applies this to every device and to threads that are already snoozed.'}
        </Text>
      </CardContent>
    </Card>
  )
}
