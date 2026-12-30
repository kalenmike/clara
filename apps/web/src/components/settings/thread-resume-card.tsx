import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { toast } from '@clara/ui/components/sonner'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import {
  useThreadResumeSettings,
  useUpdateThreadResumeSettings,
} from '@/features/threads/use-thread-resume-settings'

export function ThreadResumeCard() {
  const settings = useThreadResumeSettings()
  const update = useUpdateThreadResumeSettings()
  const enabled = update.isPending ? update.variables.enabled : settings.data?.enabled

  return (
    <Card id="setting-thread-resume">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <ArrowClockwiseIcon className="size-4" /> Resume interrupted threads
        </CardTitle>
        <CardDescription>
          Continue threads that were cut off when their adapter stopped or Clara closed.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Text>Resume when the adapter is back</Text>
            <Text variant="caption" tone="muted" className="mt-0.5">
              {settings.isError
                ? 'The hub did not return this setting. It may need an update.'
                : 'Applies to every device. Threads you stop yourself, or cut off over 24 hours ago, stay stopped.'}
            </Text>
          </div>
          <Switch
            checked={enabled ?? false}
            disabled={enabled === undefined || update.isPending}
            onCheckedChange={(next) =>
              update.mutate(
                { enabled: next },
                { onError: () => toast.error('Could not change this setting') }
              )
            }
            aria-label="Resume interrupted threads"
          />
        </div>
      </CardContent>
    </Card>
  )
}
