import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { Button } from '@clara/ui/components/button'
import { resolveActiveSpace } from '@/features/spaces/active-space'
import { spaceLocations } from '@/features/projects/project-locations'
import { useArchivedSpaces, useHarnesses, useSpaces } from '@/features/spaces/use-spaces'
import { readLastSpace } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'
import { spaceHarnessBanners } from './harness-banner-state.ts'
import { WarningIcon } from '@phosphor-icons/react'

const FIX_PATH = '/hub#notifications'

/**
 * The hub tunnel can be healthy while a harness adapter for the open Space is
 * missing, offline, or too old for the current contract. Keep the app usable
 * and surface a short, Space-scoped prompt into the hub panel, which owns the
 * adapter details and repair actions.
 */
export function HarnessBanner() {
  const { status } = useClaraConnection()
  const { spaceId } = useParams<{ spaceId?: string }>()
  const spacesQuery = useSpaces()
  const archivedSpacesQuery = useArchivedSpaces()
  const harnessesQuery = useHarnesses()
  const resolutionSpaces = useMemo(
    () => [...(spacesQuery.data ?? []), ...(archivedSpacesQuery.data ?? [])],
    [archivedSpacesQuery.data, spacesQuery.data]
  )
  const space = useMemo(
    () => resolveActiveSpace(resolutionSpaces, spaceId, readLastSpace()),
    [resolutionSpaces, spaceId]
  )

  if (status !== 'connected' || !spacesQuery.isSuccess || !harnessesQuery.isSuccess) {
    return null
  }

  const banners = spaceHarnessBanners(harnessesQuery.data ?? [], spaceLocations(space ?? null))
  if (!banners.offline && !banners.unreachableCount && !banners.outdatedCount) return null

  return (
    <>
      {banners.unreachableCount ? (
        <HarnessNotice
          title={banners.unreachableCount === 1 ? 'Harness unreachable.' : 'Harnesses unreachable.'}
          description={
            banners.unreachableCount === 1
              ? 'An adapter is connected, but its harness is not answering.'
              : `${banners.unreachableCount} adapters are connected, but their harnesses are not answering.`
          }
        />
      ) : null}
      {banners.offline ? (
        <HarnessNotice
          title="Harness unavailable."
          description="Some projects in this space cannot connect."
        />
      ) : null}
      {banners.outdatedCount ? (
        <HarnessNotice
          title={banners.outdatedCount === 1 ? 'Adapter outdated.' : 'Adapters outdated.'}
          description={
            banners.outdatedCount === 1
              ? 'This space has an incompatible adapter.'
              : `This space has ${banners.outdatedCount} incompatible adapters.`
          }
        />
      ) : null}
    </>
  )
}

function HarnessNotice({ title, description }: { title: string; description: string }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100"
    >
      <WarningIcon className="size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <span className="font-medium">{title}</span>{' '}
        <span className="text-amber-800/80 dark:text-amber-100/80">{description}</span>
      </div>
      <Button asChild variant="outline" size="sm" className="h-7">
        <Link to={FIX_PATH} aria-label="Fix this in the hub panel notifications">
          Fix
        </Link>
      </Button>
    </div>
  )
}
