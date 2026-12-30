import { useMemo } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { harnessHostSummary } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { EmptyThreadView } from '@/components/chat/empty-thread-view'
import { RecentThreadsCard } from '@/components/start/recent-threads-card'
import { resolveActiveSpace } from '@/features/spaces/active-space'
import { spaceLabel } from '@/features/spaces/space-list'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
import { resolveSpaceLocationTarget } from '@/features/projects/project-locations'
import { useNewThread } from '@/features/threads/use-new-thread'
import { settingsSpacePath, type ReturnRouteState } from '@/lib/routes'
import { readLastLocation, readLastProject, readLastSpace } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'
import { SpinnerIcon, PlusIcon, GearIcon } from '@phosphor-icons/react'

export function HomePage() {
  const routeLocation = useLocation()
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
  const { startNew, canStart, pending } = useNewThread(space)

  if (status !== 'connected' || spacesQuery.isLoading || archivedSpacesQuery.isLoading) {
    return (
      <Text
        as="div"
        variant="body"
        tone="muted"
        className="relative flex h-full items-center justify-center"
      >
        <SpinnerIcon className="mr-2 size-4 animate-spin" />
        Loading spaces…
      </Text>
    )
  }

  if (!space) {
    if (spaceId) {
      return (
        <EmptyThreadView
          title="Space not found"
          description="It may have been removed from the server."
        />
      )
    }
    return (
      <EmptyThreadView
        title="No spaces yet"
        description="Create a Clara space from the sidebar, then add a project on a paired harness."
      />
    )
  }

  if (!location) {
    return (
      <EmptyThreadView
        title="Add a project"
        description="This space has no projects yet. Add a device and a project from Settings → Spaces."
      />
    )
  }

  const returnState: ReturnRouteState = {
    from: routeLocation.pathname + routeLocation.search + routeLocation.hash,
  }
  const settingsAction = (
    <Button
      asChild
      variant="outline"
      size="icon"
      className="size-7 max-md:size-11"
      title={`Settings for ${spaceLabel(space)}`}
    >
      <Link
        to={settingsSpacePath(space.id)}
        state={returnState}
        aria-label={`Settings for ${spaceLabel(space)}`}
      >
        <GearIcon className="size-4 max-md:size-5" />
      </Link>
    </Button>
  )

  if (!canStart) {
    return (
      <EmptyThreadView
        title={`${[location.harnessLabel || 'The harness', harnessHostSummary(location.harnessHost)]
          .filter(Boolean)
          .join(' · ')} is offline`}
        description={`Reconnect it, or add a project on another device, before starting a new thread.`}
        secondaryAction={settingsAction}
        footer={<RecentThreadsCard space={space} />}
      />
    )
  }

  return (
    <EmptyThreadView
      title="What's next on the list?"
      description="Give Clara something to work on!"
      actionLabel={`New thread`}
      actionIcon={<PlusIcon className="size-4" />}
      onAction={() => startNew()}
      actionPending={pending}
      secondaryAction={settingsAction}
      footer={<RecentThreadsCard space={space} />}
    />
  )
}
