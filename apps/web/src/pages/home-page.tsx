import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { harnessHostSummary } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { EmptyThreadView } from '@/components/chat/empty-thread-view'
import { MatrixRainToggle } from '@/components/start/matrix-rain-toggle'
import { RecentThreadsCard } from '@/components/start/recent-threads-card'
import { useMatrixRain } from '@/features/background/use-matrix-rain'
import { resolveActiveSpace } from '@/features/spaces/active-space'
import { spaceLabel } from '@/features/spaces/space-list'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
import { resolveSpaceLocationTarget } from '@/features/projects/project-locations'
import { useStartThread } from '@/features/threads/use-start-thread'
import { settingsSpacePath } from '@/lib/routes'
import { readLastLocation, readLastProject, readLastSpace } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'
import { SpinnerIcon, PlusIcon, GearIcon } from '@phosphor-icons/react'

export function HomePage() {
  const { status } = useClaraConnection()
  const { spaceId } = useParams<{ spaceId?: string }>()
  const spacesQuery = useSpaces()
  const archivedSpacesQuery = useArchivedSpaces()
  const spaces = useMemo(() => spacesQuery.data ?? [], [spacesQuery.data])
  const resolutionSpaces = useMemo(
    () => [...spaces, ...(archivedSpacesQuery.data ?? [])],
    [archivedSpacesQuery.data, spaces]
  )
  const space = useMemo(
    () => resolveActiveSpace(resolutionSpaces, spaceId, readLastSpace()),
    [resolutionSpaces, spaceId]
  )
  const lastProjectID = space ? readLastProject(space.id) : null
  const lastLocationID = lastProjectID ? readLastLocation(lastProjectID) : null
  const target = useMemo(
    () => resolveSpaceLocationTarget(space, lastProjectID, lastLocationID),
    [lastLocationID, lastProjectID, space]
  )
  const location = target.location
  const { startThread, pending } = useStartThread({
    spaceID: space?.id,
    space: space ?? undefined,
    location,
  })
  const matrixRain = useMatrixRain()
  const rainToggle = (
    <MatrixRainToggle
      enabled={matrixRain.enabled}
      onEnabledChange={matrixRain.setEnabled}
      className="absolute right-4 bottom-4 z-20 max-md:right-3 max-md:bottom-3"
    />
  )

  if (status !== 'connected' || spacesQuery.isLoading || archivedSpacesQuery.isLoading) {
    return (
      <div className="relative flex h-full items-center justify-center text-sm text-muted-foreground">
        <SpinnerIcon className="mr-2 size-4 animate-spin" />
        Loading spaces…
      </div>
    )
  }

  if (!space) {
    if (spaceId) {
      return (
        <EmptyThreadView
          corner={rainToggle}
          title="Space not found"
          description="It may have been removed from the server."
        />
      )
    }
    return (
      <EmptyThreadView
        corner={rainToggle}
        title="No spaces yet"
        description="Create a Clara space from the sidebar, then add a project on a paired harness."
      />
    )
  }

  if (!location) {
    return (
      <EmptyThreadView
        corner={rainToggle}
        title="Add a project"
        description="This space has no project location yet. Add a directory from Settings → Spaces."
      />
    )
  }

  const settingsAction = (
    <Button
      asChild
      variant="outline"
      size="icon"
      className="size-7 max-md:size-11"
      title={`Settings for ${spaceLabel(space)}`}
    >
      <Link to={settingsSpacePath(space.id)} aria-label={`Settings for ${spaceLabel(space)}`}>
        <GearIcon className="size-4 max-md:size-5" />
      </Link>
    </Button>
  )

  if (!target.startable) {
    return (
      <EmptyThreadView
        corner={rainToggle}
        title={`${[location.harnessLabel || 'The harness', harnessHostSummary(location.harnessHost)]
          .filter(Boolean)
          .join(' · ')} is offline`}
        description={`Reconnect it, or choose another location from the project menu, before starting a new thread.`}
        secondaryAction={settingsAction}
        footer={<RecentThreadsCard space={space} />}
      />
    )
  }

  return (
    <EmptyThreadView
      corner={rainToggle}
      title="What's next on the list?"
      description="Give Clara something to work on!"
      actionLabel={`New thread`}
      actionIcon={<PlusIcon className="size-4" />}
      onAction={() => startThread()}
      actionPending={pending}
      secondaryAction={settingsAction}
      footer={<RecentThreadsCard space={space} />}
    />
  )
}
