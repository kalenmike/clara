import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { applyAppUpdate, dismissAppUpdate, useAppUpdate } from '@/features/updates/app-update'
import { SpinnerIcon, ArrowsClockwiseIcon } from '@phosphor-icons/react'

/**
 * Sits in the flow under the app header. An installed app can resume for days
 * without a navigation, so the update is offered instead of forced: a reload
 * would drop an open chat.
 */
export function UpdateBanner() {
  const { status, dismissed } = useAppUpdate()
  if (status === 'idle' || dismissed) return null

  const applying = status === 'applying'

  return (
    <Text
      as="div"
      role="status"
      aria-live="polite"
      variant="body"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-muted/60 px-3 py-2"
    >
      <ArrowsClockwiseIcon className="size-4 shrink-0 text-muted-foreground" />
      <Text as="p" className="min-w-0 flex-1">
        A new version of Clara is ready.
        <Text as="span" variant="caption" tone="muted" className="block">
          Update now, or keep working and it installs the next time Clara starts.
        </Text>
      </Text>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="h-11 px-4 md:h-8"
          onClick={() => void applyAppUpdate()}
          disabled={applying}
        >
          {applying && <SpinnerIcon className="size-4 animate-spin" />}
          {applying ? 'Updating…' : 'Update'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-11 px-4 md:h-8"
          onClick={dismissAppUpdate}
          disabled={applying}
        >
          Later
        </Button>
      </div>
    </Text>
  )
}
