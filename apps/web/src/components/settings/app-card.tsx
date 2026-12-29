import { useState } from 'react'
import { Button } from '@clara/ui/components/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Separator } from '@clara/ui/components/separator'
import { Text } from '@clara/ui/components/typography'
import { clearCachedAppDataWithFeedback } from '@/features/updates/clear-cached-app-data'
import { applyAppUpdate, useAppUpdate } from '@/features/updates/app-update'
import { claraBuildLabel, claraBuildTitle, claraVersionLabel } from '@/lib/build-info'
import { isStandalone } from '@/lib/runtime'
import { SpinnerIcon, ArrowsClockwiseIcon, TrashIcon } from '@phosphor-icons/react'

/**
 * The escape hatch for a wedged PWA: clearing the caches and reloading repairs
 * a stale app without asking anyone to delete and re-add the home-screen icon.
 * The desktop shell installs with its app, so it has no caches to clear.
 */
export function AppCard({ simplified }: { simplified: boolean }) {
  const { status, channel } = useAppUpdate()
  const [clearing, setClearing] = useState(false)
  const applying = status === 'applying'
  const installed = channel === 'installer'

  const clearCachedData = () => {
    if (clearing) return
    setClearing(true)
    void clearCachedAppDataWithFeedback()
  }

  return (
    <Card id="setting-app">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <ArrowsClockwiseIcon className="size-4" /> App
        </CardTitle>
        {!simplified && (
          <CardDescription>
            The installed Clara build, and a way out of a stale one.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <Text as="span" variant="inherit" tone="muted">
            Version
          </Text>
          <Text as="span" variant="caption" font="mono" className="max-w-[70%] truncate text-right">
            {claraVersionLabel()}
          </Text>
        </div>
        {!simplified && (
          <>
            <div className="flex items-start justify-between gap-4">
              <Text as="span" variant="inherit" tone="muted">
                Build
              </Text>
              <Text
                as="span"
                variant="caption"
                font="mono"
                className="max-w-[70%] truncate text-right"
                title={claraBuildTitle}
              >
                {claraBuildLabel}
              </Text>
            </div>
            <div className="flex items-start justify-between gap-4">
              <Text as="span" variant="inherit" tone="muted">
                Running as
              </Text>
              <Text as="span" variant="caption" className="max-w-[70%] truncate text-right">
                {installed ? 'desktop app' : isStandalone() ? 'installed app' : 'browser tab'}
              </Text>
            </div>
          </>
        )}
        <div className="flex items-start justify-between gap-4">
          <Text as="span" variant="inherit" tone="muted">
            Updates
          </Text>
          <Text as="span" variant="caption" className="max-w-[70%] truncate text-right">
            {installed
              ? 'installed with the app'
              : status === 'available'
                ? 'a new version is ready'
                : status === 'applying'
                  ? 'updating'
                  : 'up to date'}
          </Text>
        </div>
        {status === 'available' && (
          <Button size="sm" onClick={() => void applyAppUpdate()} disabled={applying}>
            {applying && <SpinnerIcon className="size-4 animate-spin" />}
            {applying ? 'Updating…' : 'Update and reload'}
          </Button>
        )}
        {!installed && (
          <>
            <Separator />
            {!simplified && (
              <Text variant="caption" tone="muted">
                Clearing cached files reloads Clara and downloads the current build. Pairing,
                settings, and drafts stay on this device; notifications may need to be turned on
                again.
              </Text>
            )}
            <Button
              id="setting-clear-cache"
              variant="outline"
              size="sm"
              onClick={clearCachedData}
              disabled={clearing}
              aria-busy={clearing}
            >
              {clearing ? (
                <>
                  <SpinnerIcon className="size-4 animate-spin" /> Clearing…
                </>
              ) : (
                <>
                  <TrashIcon className="size-4" /> Clear cached app data
                </>
              )}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
