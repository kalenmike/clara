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
        <CardTitle className="flex items-center gap-2 text-sm">
          <ArrowsClockwiseIcon className="size-4" /> App
        </CardTitle>
        {!simplified && (
          <CardDescription>
            The installed Clara build, and a way out of a stale one.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex items-start justify-between gap-4">
          <span className="text-muted-foreground">Version</span>
          <span className="max-w-[70%] truncate text-right font-mono text-xs">
            {claraVersionLabel()}
          </span>
        </div>
        {!simplified && (
          <>
            <div className="flex items-start justify-between gap-4">
              <span className="text-muted-foreground">Build</span>
              <span
                className="max-w-[70%] truncate text-right font-mono text-xs"
                title={claraBuildTitle}
              >
                {claraBuildLabel}
              </span>
            </div>
            <div className="flex items-start justify-between gap-4">
              <span className="text-muted-foreground">Running as</span>
              <span className="max-w-[70%] truncate text-right text-xs">
                {installed ? 'desktop app' : isStandalone() ? 'installed app' : 'browser tab'}
              </span>
            </div>
          </>
        )}
        <div className="flex items-start justify-between gap-4">
          <span className="text-muted-foreground">Updates</span>
          <span className="max-w-[70%] truncate text-right text-xs">
            {installed
              ? 'installed with the app'
              : status === 'available'
                ? 'a new version is ready'
                : status === 'applying'
                  ? 'updating'
                  : 'up to date'}
          </span>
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
              <p className="text-xs text-muted-foreground">
                Clearing cached files reloads Clara and downloads the current build. Pairing,
                settings, and drafts stay on this device; notifications may need to be turned on
                again.
              </p>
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
