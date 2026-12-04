import { useState } from 'react'
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@clara/ui/components/button'
import { useHarnesses } from '@/features/spaces/use-spaces'
import { useClaraConnection } from '@clara/sdk-react'
import { harnessBanners } from './harness-banner-state.ts'

/**
 * The hub tunnel can be healthy while every harness adapter is missing,
 * offline, or too old for the current contract. Keep the app usable and
 * surface each problem as its own retryable or actionable banner instead of
 * failing the connection screen.
 */
export function HarnessBanner() {
  const { status } = useClaraConnection()
  const harnessesQuery = useHarnesses()
  const [retrying, setRetrying] = useState(false)

  if (status !== 'connected' || !harnessesQuery.isSuccess) return null
  const banners = harnessBanners(harnessesQuery.data ?? [])
  if (!banners.offline && !banners.outdated) return null

  const retry = async () => {
    setRetrying(true)
    try {
      await harnessesQuery.refetch()
    } finally {
      setRetrying(false)
    }
  }

  return (
    <>
      {banners.offline ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100"
        >
          <AlertTriangle className="size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="font-medium">Harness unavailable.</span>{' '}
            <span className="text-amber-800/80 dark:text-amber-100/80">{banners.offline}</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7"
            onClick={() => void retry()}
            disabled={retrying}
          >
            {retrying ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            Retry
          </Button>
        </div>
      ) : null}
      {banners.outdated ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100"
        >
          <AlertTriangle className="size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="font-medium">Adapter outdated.</span>{' '}
            <span className="text-amber-800/80 dark:text-amber-100/80">
              {banners.outdated.message} Run{' '}
              {banners.outdated.commands.map((command, index) => (
                <span key={command}>
                  {index > 0 ? ', ' : ''}
                  <code className="rounded bg-amber-500/15 px-1 py-0.5 font-mono">{command}</code>
                </span>
              ))}{' '}
              on the harness host, or update it from the hub panel.
            </span>
          </div>
        </div>
      ) : null}
    </>
  )
}
