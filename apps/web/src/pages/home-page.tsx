import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { Loader2, Plus, Settings } from 'lucide-react'
import { harnessHostSummary } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { EmptySessionView } from '@/components/chat/empty-session-view'
import { InboxMonitorToggle } from '@/components/chat/inbox-monitor-toggle'
import { resolveActiveSpace } from '@/features/spaces/active-space'
import { spaceLabel } from '@/features/spaces/space-list'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
import { resolveSpaceLocationTarget } from '@/features/projects/project-locations'
import { useSessions } from '@/features/sessions/use-sessions'
import { useStartSession } from '@/features/sessions/use-start-session'
import { useSessionWording } from '@/features/sessions/use-wording'
import { settingsSpacePath } from '@/lib/routes'
import { readLastLocation, readLastProject, readLastSpace } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'

export function HomePage() {
  const { status } = useClaraConnection()
  const { spaceId } = useParams<{ spaceId?: string }>()
  const { lowerSingular } = useSessionWording()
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
  const sessionsQuery = useSessions(space?.id ?? null, '', Boolean(space?.projects.length))
  const latest = sessionsQuery.data?.data[0]
  const { startSession, pending } = useStartSession({
    spaceID: space?.id,
    space: space ?? undefined,
    location,
    agent: latest?.agent,
  })

  if (status !== 'connected' || spacesQuery.isLoading || archivedSpacesQuery.isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        Loading spaces…
      </div>
    )
  }

  if (!space) {
    if (spaceId) {
      return (
        <EmptySessionView
          title="Space not found"
          description="It may have been removed from the server."
        />
      )
    }
    return (
      <EmptySessionView
        title="No spaces yet"
        description="Create a Clara space from the sidebar, then add a project on a paired harness."
      />
    )
  }

  if (!location) {
    return (
      <EmptySessionView
        title="Add a project"
        description="This space has no project location yet. Add a directory from Settings → Spaces."
      />
    )
  }

  if (!target.startable) {
    return (
      <EmptySessionView
        title={`${[location.harnessLabel || 'The harness', harnessHostSummary(location.harnessHost)]
          .filter(Boolean)
          .join(' · ')} is offline`}
        description={`Reconnect it, or choose another location from the project menu, before starting a new ${lowerSingular}.`}
        footer={<InboxMonitorToggle />}
      />
    )
  }

  return (
    <EmptySessionView
      title="What's next on the list?"
      description="Give Clara something to work on!"
      actionLabel={`New ${lowerSingular}`}
      actionIcon={<Plus className="size-4" />}
      onAction={() => startSession()}
      actionPending={pending}
      secondaryAction={
        <Button
          asChild
          variant="outline"
          size="icon"
          className="size-7 max-md:size-11"
          title={`Settings for ${spaceLabel(space)}`}
        >
          <Link to={settingsSpacePath(space.id)} aria-label={`Settings for ${spaceLabel(space)}`}>
            <Settings className="size-4 max-md:size-5" />
          </Link>
        </Button>
      }
      footer={<InboxMonitorToggle />}
    />
  )
}
