import { Link } from 'react-router'
import { SpaceMetaCard } from '@/components/spaces/space-meta-card'
import { SpaceOverviewCard } from '@/components/spaces/space-overview-card'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { HarnessScopeProvider } from '@/features/harness/harness-scope'
import { useSpace } from '@/features/spaces/use-spaces'
import { useSpaceStats } from '@/features/spaces/use-space-stats'
import { SETTINGS_SPACES_PATH } from '@/lib/routes'
import { SpinnerIcon } from '@phosphor-icons/react'

/**
 * One space's projects and settings. It is mounted inside the Settings Spaces
 * tab, so the Settings page supplies the frame and scrolling surface. Threads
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
        <SpinnerIcon className="size-4 animate-spin" /> Loading space…
      </Centered>
    )
  }

  if (!space) {
    return (
      <Centered>
        <div className="text-center">
          <Text as="p" weight="medium">
            Space not found
          </Text>
          <Text as="p" variant="caption" tone="muted" className="mt-1">
            It may have been removed from the server.
          </Text>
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
        <SpaceMetaCard space={space} stats={statsQuery.data} statsPending={statsQuery.isPending} />
      </div>
    </HarnessScopeProvider>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <Text
      as="div"
      variant="body"
      tone="muted"
      className="flex items-center justify-center gap-2 py-8"
    >
      {children}
    </Text>
  )
}
