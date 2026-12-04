import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FolderGit2, FolderPlus, Loader2 } from 'lucide-react'
import { AddSpaceDialog } from '@/components/spaces/add-space-dialog'
import { SpaceCard } from '@/components/spaces/space-card'
import { SpaceFilter } from '@/components/spaces/space-filter'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { filterVisibleSpaces, sortSpacesByRecency } from '@/features/spaces/space-list'
import { useSpaceSessionPresence } from '@/features/spaces/use-space-presence'
import { useShowArchivedSpaces } from '@/features/spaces/use-show-archived-spaces'
import { useShowEmptySpaces } from '@/features/spaces/use-show-empty-spaces'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
import { formatCount } from '@/lib/format'

/**
 * The space browser. It is mounted inside the Settings Spaces tab, so it owns
 * its content only: the Settings page provides the frame, heading, and
 * scrolling surface.
 */
export function SpacesView() {
  const queryClient = useQueryClient()
  const spacesQuery = useSpaces()
  const archivedQuery = useArchivedSpaces()
  const { showEmpty, setShowEmpty } = useShowEmptySpaces()
  const { showArchived } = useShowArchivedSpaces()
  const [addOpen, setAddOpen] = useState(false)
  const active = useMemo(() => spacesQuery.data ?? [], [spacesQuery.data])
  const archived = useMemo(() => archivedQuery.data ?? [], [archivedQuery.data])
  const spaces = useMemo(
    () => sortSpacesByRecency(showArchived ? [...active, ...archived] : active),
    [active, archived, showArchived]
  )
  const spaceIDs = useMemo(
    () => spaces.filter((space) => space.projects.length > 0).map((space) => space.id),
    [spaces]
  )
  const {
    hasSessions,
    incomplete: presenceIncomplete,
    pending: presencePending,
    failed: presenceFailed,
  } = useSpaceSessionPresence(spaceIDs, !showEmpty)
  const visibleSpaces = useMemo(
    () => filterVisibleSpaces(spaces, hasSessions, showEmpty, presenceIncomplete),
    [hasSessions, presenceIncomplete, spaces, showEmpty]
  )

  const loading =
    spacesQuery.isLoading ||
    (showArchived && archivedQuery.isLoading) ||
    (!showEmpty && presencePending)
  const hiddenCount = spaces.length - visibleSpaces.length
  const description = loading
    ? 'Loading spaces…'
    : hiddenCount > 0
      ? `${formatCount(visibleSpaces.length)} of ${formatCount(spaces.length)} spaces`
      : `${formatCount(visibleSpaces.length)} ${visibleSpaces.length === 1 ? 'space' : 'spaces'}`

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <FolderGit2 className="size-4" /> Spaces
            {!loading && (
              <Badge variant="secondary" className="text-[10px]">
                {formatCount(visibleSpaces.length)}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
          <CardAction className="flex flex-wrap items-center justify-end gap-1">
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <FolderPlus className="size-4" /> New space
            </Button>
            <SpaceFilter />
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4">
          {loading ? (
            <Centered>
              <Loader2 className="size-4 animate-spin" /> Loading spaces…
            </Centered>
          ) : spacesQuery.isError ? (
            <Centered>
              <div className="text-center">
                <p className="text-sm font-medium">Could not load spaces</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  The hub did not answer. Try again.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => void spacesQuery.refetch()}
                >
                  Retry
                </Button>
              </div>
            </Centered>
          ) : (
            <>
              {presenceFailed && visibleSpaces.length > 0 && (
                <div className="rounded-lg bg-muted/50 px-4 py-3 text-xs text-muted-foreground">
                  Some spaces could not be checked for sessions.{' '}
                  <button
                    className="underline"
                    onClick={() =>
                      void queryClient.invalidateQueries({ queryKey: ['space-presence'] })
                    }
                  >
                    Retry
                  </button>
                </div>
              )}

              {presenceIncomplete.size > 0 && (
                <div className="rounded-lg bg-muted/50 px-4 py-3 text-xs text-muted-foreground">
                  Some spaces span a harness that is offline or failed to answer. Their counts may
                  be incomplete.
                </div>
              )}

              {visibleSpaces.length === 0 ? (
                presenceFailed ? (
                  <EmptyState
                    title="Could not check for sessions"
                    description="The hub could not load sessions for these spaces. Try again or show every space."
                  >
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void queryClient.invalidateQueries({ queryKey: ['space-presence'] })
                      }
                    >
                      Retry
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setShowEmpty(true)}>
                      Show empty spaces
                    </Button>
                  </EmptyState>
                ) : spaces.length === 0 ? (
                  <EmptyState
                    title="No spaces yet"
                    description="Create a Clara space, then add a project on one or more paired harnesses."
                  >
                    <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
                      <FolderPlus className="size-4" /> New space
                    </Button>
                  </EmptyState>
                ) : (
                  <EmptyState
                    title="No spaces with sessions"
                    description={`Every visible space is empty${showArchived ? '' : ' or archived'}.`}
                  >
                    <Button variant="outline" size="sm" onClick={() => setShowEmpty(true)}>
                      Show empty spaces
                    </Button>
                  </EmptyState>
                )
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {visibleSpaces.map((space) => (
                    <SpaceCard key={space.id} project={space} />
                  ))}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <AddSpaceDialog open={addOpen} onOpenChange={setAddOpen} />
    </>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
      {children}
    </div>
  )
}

function EmptyState({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <div className="p-6 text-center">
      <FolderGit2 className="mx-auto size-8 text-muted-foreground" />
      <p className="mt-3 text-sm font-medium">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  )
}
