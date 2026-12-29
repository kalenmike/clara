import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import type { ClaraSpace } from '@clara/api-contract'
import { AddDeviceMenu } from '@/components/spaces/add-device-menu'
import { AddProjectDialog } from '@/components/spaces/add-project-dialog'
import { DeviceProjectsSection } from '@/components/spaces/device-projects'
import { MergeSuggestions } from '@/components/spaces/merge-suggestion'
import { SpaceActionsMenu } from '@/components/spaces/space-actions'
import { SpaceIconEditor } from '@/components/spaces/space-icon-editor'
import { SpaceStartupScript } from '@/components/spaces/space-startup-script'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { Separator } from '@clara/ui/components/separator'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Text, TextLink } from '@clara/ui/components/typography'
import { spaceDeviceProjects } from '@/features/projects/project-devices'
import { spaceLabel, spaceProjectSummary } from '@/features/spaces/space-list'
import { describePartialHarnesses, type SpaceStats } from '@/features/spaces/space-stats'
import { useSyncSpace } from '@/features/spaces/use-spaces'
import { formatCount } from '@/lib/format'
import { SETTINGS_SPACES_PATH } from '@/lib/routes'
import { ArrowLeftIcon, SpinnerIcon, ArrowsClockwiseIcon } from '@phosphor-icons/react'

export function SpaceOverviewCard({
  space,
  stats,
  statsPending,
  statsFailed,
}: {
  space: ClaraSpace
  stats: SpaceStats | undefined
  statsPending: boolean
  statsFailed: boolean
}) {
  const sync = useSyncSpace(space.id)
  const [addingOn, setAddingOn] = useState<string | null>(null)
  const [highlightedID, setHighlightedID] = useState<string | null>(null)
  const groups = useMemo(() => spaceDeviceProjects(space), [space])
  const label = spaceLabel(space)
  const archived = space.time.archived !== undefined

  return (
    <>
      <Card>
        <CardHeader>
          <Text
            as="span"
            variant="caption"
            tone="muted"
            className="transition-colors hover:text-foreground"
          >
            <TextLink
              asChild
              variant="quiet"
              className="inline-flex w-fit items-center gap-1.5 hover:no-underline"
            >
              <Link to={SETTINGS_SPACES_PATH}>
                <ArrowLeftIcon className="size-3.5" /> All Spaces
              </Link>
            </TextLink>
          </Text>
          <div className="flex min-w-0 items-start gap-3 pt-4">
            <SpaceIconEditor space={space} />
            <div className="min-w-0">
              <CardTitle variant="body">{label}</CardTitle>
              <Text variant="caption" font="mono" tone="muted" className="mt-0.5 truncate">
                {spaceProjectSummary(space)}
              </Text>
            </div>
          </div>
          <CardAction className="flex items-center gap-1">
            <SpaceActionsMenu space={space} />
          </CardAction>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {archived && <Badge variant="outline">Archived</Badge>}
            {statsPending ? (
              <>
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-5 w-16" />
              </>
            ) : statsFailed || !stats ? (
              <Text as="span" variant="caption" tone="muted">
                Thread counts unavailable
              </Text>
            ) : (
              <>
                <Badge variant="secondary">{formatCount(stats.active)} active</Badge>
                <Badge variant="outline" title="Archived threads">
                  {formatCount(stats.archived)} inactive
                </Badge>
                <Badge variant="outline">
                  {formatCount(stats.total)}
                  {stats.truncated ? '+' : ''} total
                </Badge>
                {stats.partial && (
                  <Badge
                    variant="outline"
                    className="text-muted-foreground"
                    title={describePartialHarnesses(stats.harnesses)}
                  >
                    partial
                  </Badge>
                )}
              </>
            )}
          </div>

          <Separator />

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <Text weight="medium">Devices and projects</Text>
                <Text variant="caption" tone="muted">
                  Add a device, then the folders on it that belong to this Space.
                </Text>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="max-md:h-11"
                  onClick={() => sync.mutate()}
                  disabled={sync.isPending}
                >
                  {sync.isPending ? (
                    <SpinnerIcon className="size-3.5 animate-spin" />
                  ) : (
                    <ArrowsClockwiseIcon className="size-3.5" />
                  )}
                  Sync
                </Button>
                <AddDeviceMenu space={space} />
              </div>
            </div>

            <MergeSuggestions space={space} />

            {groups.length === 0 ? (
              <div className="rounded-popover border border-dashed p-4 text-center">
                <Text>This Space has no devices yet.</Text>
                <Text variant="caption" tone="muted" className="mt-1">
                  Add the device your code is on, then choose its projects.
                </Text>
              </div>
            ) : (
              <div className="space-y-3">
                {groups.map((group) => (
                  <DeviceProjectsSection
                    key={group.device.hostID}
                    space={space}
                    group={group}
                    disabled={sync.isPending}
                    highlightedID={highlightedID}
                    onHighlight={setHighlightedID}
                    onAddProject={() => setAddingOn(group.device.hostID)}
                  />
                ))}
              </div>
            )}
          </div>

          <Separator />

          <SpaceStartupScript space={space} />
        </CardContent>
      </Card>

      {addingOn && (
        <AddProjectDialog space={space} hostID={addingOn} onClose={() => setAddingOn(null)} />
      )}
    </>
  )
}
