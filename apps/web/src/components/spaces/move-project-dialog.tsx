import { useState } from 'react'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraProject, ClaraSpace } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import { RadioGroup, RadioGroupItem } from '@clara/ui/components/radio-group'
import { SpaceAvatar } from '@/components/spaces/space-avatar'
import { projectLabel } from '@/features/projects/project-locations'
import { spaceHasFolder } from '@/features/projects/project-move'
import { spaceLabel, spaceProjectSummary } from '@/features/spaces/space-list'
import { useMoveProject } from '@/features/spaces/use-spaces'
import { SpinnerIcon } from '@phosphor-icons/react'

/** Lists longer than this get a search field. */
const SEARCH_THRESHOLD = 6

/**
 * Move a project and its Cases to another space. It says that a project can
 * also be in several spaces, so moving is not mistaken for the only choice.
 */
export function MoveProjectDialog({
  project,
  source,
  targets,
  initialTargetID = null,
  onClose,
}: {
  project: ClaraProject
  source: ClaraSpace
  targets: readonly ClaraSpace[]
  initialTargetID?: string | null
  onClose: () => void
}) {
  const [targetID, setTargetID] = useState(initialTargetID)
  const [search, setSearch] = useState('')
  const move = useMoveProject(source.id)
  const label = projectLabel(project)
  const target = targets.find((space) => space.id === targetID)
  const query = search.trim().toLowerCase()
  const shown = query
    ? targets.filter((space) => spaceLabel(space).toLowerCase().includes(query))
    : targets

  const confirm = () => {
    if (!target) return
    move.mutate(
      { projectID: project.id, targetSpaceID: target.id },
      {
        onSuccess: ({ cases }) => {
          const moved = cases === 0 ? '' : ` with ${cases} ${cases === 1 ? 'Case' : 'Cases'}`
          toast.success(`Moved ${label} to ${spaceLabel(target)}${moved}`)
          onClose()
        },
        onError: (error) =>
          toast.error('Could not move the project', { description: error.message }),
      }
    )
  }

  return (
    <Dialog open onOpenChange={(open) => (open || move.isPending ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move {label} to another Space?</DialogTitle>
          <DialogDescription>
            Its Cases and threads move with it, and it leaves {spaceLabel(source)}. Files on disk
            are not touched.
          </DialogDescription>
        </DialogHeader>
        <Text tone="muted">
          A project can be in more than one Space. To use it in both, add its folder to the other
          Space instead. Threads are shared between them, but each Space keeps its own Cases.
        </Text>

        {targets.length > SEARCH_THRESHOLD && (
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search spaces"
            aria-label="Search spaces"
          />
        )}
        <RadioGroup
          value={targetID ?? ''}
          onValueChange={setTargetID}
          disabled={move.isPending}
          aria-label="Move to"
          className="block -mx-1 max-h-[min(40vh,18rem)] overflow-y-auto px-1"
        >
          {shown.length === 0 && (
            <Text tone="muted" className="px-2 py-6 text-center">
              No spaces match your search.
            </Text>
          )}
          {shown.map((space) => {
            const id = `move-project-target-${space.id}`
            return (
              <Label
                key={space.id}
                htmlFor={id}
                onClick={() => {
                  if (!move.isPending) setTargetID(space.id)
                }}
                className="flex cursor-pointer items-center gap-3 rounded-control px-2 py-2 leading-normal font-normal hover:state-hover max-md:min-h-11"
              >
                <RadioGroupItem
                  id={id}
                  value={space.id}
                  disabled={move.isPending}
                  className="size-4 shrink-0"
                />
                <SpaceAvatar space={space} size="sm" />
                <span className="min-w-0 flex-1">
                  <Text as="span" className="block truncate">
                    {spaceLabel(space)}
                  </Text>
                  <Text as="span" variant="caption" tone="muted" className="block truncate">
                    {spaceHasFolder(space, project)
                      ? 'Already has this project'
                      : spaceProjectSummary(space)}
                  </Text>
                </span>
              </Label>
            )
          })}
        </RadioGroup>

        {target && spaceHasFolder(target, project) && (
          <Text weight="medium" role="status">
            {spaceLabel(target)} already has this project, so the two will be combined. This can’t
            be undone.
          </Text>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={move.isPending}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={!target || move.isPending}>
            {move.isPending && <SpinnerIcon className="size-4 animate-spin" />}
            Move project
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
