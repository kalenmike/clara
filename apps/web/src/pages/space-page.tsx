import { Link } from 'react-router'
import { Loader2 } from 'lucide-react'
import { SpaceMetaCard } from '@/components/spaces/space-meta-card'
import { SpaceOverviewCard } from '@/components/spaces/space-overview-card'
import { Button } from '@clara/ui/components/button'
import { HarnessScopeProvider } from '@/features/harness/harness-scope'
import { useSpace } from '@/features/spaces/use-spaces'
import { useSpaceStats } from '@/features/spaces/use-space-stats'
import { SETTINGS_SPACES_PATH } from '@/lib/routes'

/**
 * One space's projects and settings. It is mounted inside the Settings Spaces
 * tab, so the Settings page supplies the frame and scrolling surface. Sessions
 * stay out of this page because the sidebar already lists them.
 */
export function SpaceView({ spaceID }: { spaceID: string }) {
  const spaceQuery = useSpace(spaceID)
  const space = spaceQuery.space
  const statsQuery = useSpaceStats(space?.id ?? null)
  const harnessID = space?.projects
    .flatMap((project) => project.locations)
    .find((location) => location.online)?.harnessID

  if (spaceQuery.isLoading) {
    return (
      <Centered>
        <Loader2 className="size-4 animate-spin" /> Loading space…
      </Centered>
    )
  }

  if (!space) {
    return (
      <Centered>
        <div className="text-center">
          <p className="text-sm font-medium">Space not found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            It may have been removed from the server.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-4">
            <Link to={SETTINGS_SPACES_PATH}>Back to spaces</Link>
          </Button>
        </div>
      </Centered>
    )
  }

  return (
    <HarnessScopeProvider harnessID={harnessID}>
      <div className="space-y-4">
        <SpaceOverviewCard
          space={space}
          stats={statsQuery.data}
          statsPending={statsQuery.isPending}
          statsFailed={statsQuery.isError}
        />
        <SpaceMetaCard
          project={space}
          stats={statsQuery.data}
          statsPending={statsQuery.isPending}
        />
      </div>
    </HarnessScopeProvider>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
      {children}
    </div>
  )
}
