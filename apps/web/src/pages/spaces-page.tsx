import { useMemo, useState } from 'react'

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
import { Text } from '@clara/ui/components/typography'
import { sortSpacesByRecency } from '@/features/spaces/space-list'
import { useShowArchivedSpaces } from '@/features/spaces/use-show-archived-spaces'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
import { formatCount } from '@/lib/format'
import { FolderPlusIcon, SpinnerIcon, FolderSimpleIcon } from '@phosphor-icons/react'

/**
 * The space browser. It is mounted inside the Settings Spaces tab, so it owns
 * its content only: the Settings page provides the frame, heading, and
 * scrolling surface.
 */
export function SpacesView() {
  const spacesQuery = useSpaces()
  const archivedQuery = useArchivedSpaces()
  const { showArchived, setShowArchived } = useShowArchivedSpaces()
  const [addOpen, setAddOpen] = useState(false)
  const active = useMemo(() => spacesQuery.data ?? [], [spacesQuery.data])
  const archived = useMemo(() => archivedQuery.data ?? [], [archivedQuery.data])
  const spaces = useMemo(
    () => sortSpacesByRecency(showArchived ? [...active, ...archived] : active),
    [active, archived, showArchived]
  )

  const loading = spacesQuery.isLoading || (showArchived && archivedQuery.isLoading)
  const description = loading
    ? 'Loading spaces…'
    : `${formatCount(spaces.length)} ${spaces.length === 1 ? 'space' : 'spaces'}`

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle variant="body" className="flex items-center gap-2">
            <FolderSimpleIcon className="size-4" /> Spaces
            {!loading && (
              <Badge variant="secondary" size="micro">
                {formatCount(spaces.length)}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
          <CardAction className="flex flex-wrap items-center justify-end gap-1">
            <SpaceFilter />
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <FolderPlusIcon className="size-4" /> New space
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4">
          {loading ? (
            <Centered>
              <SpinnerIcon className="size-4 animate-spin" /> Loading spaces…
            </Centered>
          ) : spacesQuery.isError ? (
            <Centered>
              <div className="text-center">
                <Text as="p" weight="medium">
                  Could not load spaces
                </Text>
                <Text as="p" variant="caption" tone="muted" className="mt-1">
                  The hub did not answer. Try again.
                </Text>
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
          ) : spaces.length === 0 ? (
            archived.length > 0 && !showArchived ? (
              <EmptyState title="No active spaces" description="Every space is archived.">
                <Button variant="outline" size="sm" onClick={() => setShowArchived(true)}>
                  Show archived spaces
                </Button>
              </EmptyState>
            ) : (
              <EmptyState
                title="No spaces yet"
                description="Create a Clara space, then add a project on one or more paired harnesses."
              >
                <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
                  <FolderPlusIcon className="size-4" /> New space
                </Button>
              </EmptyState>
            )
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {spaces.map((space) => (
                <SpaceCard key={space.id} space={space} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <AddSpaceDialog open={addOpen} onOpenChange={setAddOpen} />
    </>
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
      <FolderSimpleIcon className="mx-auto size-8 text-muted-foreground" />
      <Text as="p" weight="medium" className="mt-3">
        {title}
      </Text>
      <Text as="p" variant="caption" tone="muted" className="mt-1">
        {description}
      </Text>
      <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  )
}
