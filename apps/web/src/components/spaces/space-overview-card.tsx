import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import type { ClaraProjectLocation, ClaraSpace } from '@clara/api-contract'
import { AddProjectDialog } from '@/components/spaces/add-project-dialog'
import { ProjectRow } from '@/components/spaces/project-row'
import { SpaceActionsMenu } from '@/components/spaces/space-actions'
import { SpaceAvatar } from '@/components/spaces/space-avatar'
import { SpaceSettingsFields } from '@/components/spaces/space-settings-fields'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Separator } from '@clara/ui/components/separator'
import { Skeleton } from '@clara/ui/components/skeleton'
import { spaceLabel, spaceProjectSummary } from '@/features/spaces/space-list'
import { describePartialHarnesses, type SpaceStats } from '@/features/spaces/space-stats'
import { useRemoveLocation, useSyncSpace } from '@/features/spaces/use-spaces'
import { formatCount } from '@/lib/format'
import { SETTINGS_SPACES_PATH } from '@/lib/routes'
import {
  ArrowLeftIcon,
  FolderPlusIcon,
  SpinnerIcon,
  ArrowsClockwiseIcon,
} from '@phosphor-icons/react'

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
  const removeLocation = useRemoveLocation(space.id)
  const [projectOpen, setProjectOpen] = useState(false)
  const [removing, setRemoving] = useState<ClaraProjectLocation | null>(null)
  const pending = sync.isPending || removeLocation.isPending
  const label = spaceLabel(space)
  const archived = space.time.archived !== undefined

  const confirmRemove = () => {
    if (!removing) return
    removeLocation.mutate(
      { projectID: removing.projectID, locationID: removing.id },
      {
        onSuccess: () => {
          toast.success('Location removed from Clara')
          setRemoving(null)
        },
        onError: () => toast.error('Could not remove the location'),
      }
    )
  }

  return (
    <>
      <Card>
        <CardHeader>
          <Link
            to={SETTINGS_SPACES_PATH}
            className="inline-flex w-fit items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeftIcon className="size-3.5" /> All Spaces
          </Link>
          <div className="flex min-w-0 items-start gap-3">
            <SpaceAvatar space={space} size="md" />
            <div className="min-w-0">
              <CardTitle className="text-sm">{label}</CardTitle>
              <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                {spaceProjectSummary(space)}
              </p>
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
              <span className="text-xs text-muted-foreground">Thread counts unavailable</span>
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
                <p className="text-sm font-medium">Projects</p>
                <p className="text-xs text-muted-foreground">
                  Each project is a directory, with one location per harness.
                </p>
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
                <Button
                  variant="outline"
                  size="sm"
                  className="max-md:h-11"
                  onClick={() => setProjectOpen(true)}
                >
                  <FolderPlusIcon className="size-3.5" /> Add
                </Button>
              </div>
            </div>

            {space.projects.length === 0 ? (
              <div className="rounded-lg border border-dashed p-4 text-center">
                <p className="text-sm">This space has no projects yet.</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Add a directory on a paired harness before creating threads.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 max-md:h-11"
                  onClick={() => setProjectOpen(true)}
                >
                  <FolderPlusIcon className="size-3.5" /> Add project
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {space.projects.map((project) => (
                  <ProjectRow
                    key={project.id}
                    project={project}
                    disabled={pending}
                    onRemove={setRemoving}
                  />
                ))}
              </div>
            )}
          </div>

          <Separator />

          <SpaceSettingsFields space={space} />
        </CardContent>
      </Card>

      <AddProjectDialog space={space} open={projectOpen} onOpenChange={setProjectOpen} />

      <Dialog
        open={removing !== null}
        onOpenChange={(open) => (open ? undefined : setRemoving(null))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove this location?</DialogTitle>
            <DialogDescription>
              {removing?.canonical ?? removing?.directory} on{' '}
              {removing?.harnessLabel || removing?.harnessKind || 'its harness'} is removed from
              this Clara project. The harness project and its threads stay untouched.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRemoving(null)}
              disabled={removeLocation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmRemove}
              disabled={removeLocation.isPending}
            >
              {removeLocation.isPending && <SpinnerIcon className="size-4 animate-spin" />}
              Remove location
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
