import { useState } from 'react'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraProject, ClaraSpace } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { MergeProjectsDialog } from '@/components/spaces/merge-projects-dialog'
import { projectLabel } from '@/features/projects/project-locations'
import { useMergeProjects, useUpdateProject } from '@/features/spaces/use-spaces'

function SuggestionRow({ target, from }: { target: ClaraProject; from: ClaraProject }) {
  const merge = useMergeProjects(target.spaceID)
  const update = useUpdateProject(target.spaceID)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const failed = () => toast.error('Could not save your choice. Try again.')

  return (
    <div className="flex items-center justify-between gap-3 rounded-popover border border-dashed px-3 py-2">
      <Text variant="caption" tone="muted" className="min-w-0">
        <Text as="span" variant="inherit" weight="medium" className="text-foreground">
          {projectLabel(target)}
        </Text>{' '}
        ({target.canonical}) and{' '}
        <Text as="span" variant="inherit" weight="medium" className="text-foreground">
          {projectLabel(from)}
        </Text>{' '}
        ({from.canonical}) are copies of the same repository.
      </Text>
      <Button variant="outline" size="sm" className="max-md:h-11" onClick={() => setOpen(true)}>
        Review
      </Button>
      {open && (
        <MergeProjectsDialog
          name={projectLabel(target)}
          pending={merge.isPending || update.isPending}
          onClose={close}
          onMerge={() =>
            merge.mutate(
              { projectID: target.id, from: from.id },
              {
                onSuccess: () => {
                  toast.success(`Merged into ${projectLabel(target)}`)
                  close()
                },
                onError: failed,
              }
            )
          }
          onKeepSeparate={() =>
            update.mutate(
              { projectID: from.id, keepSeparate: true },
              { onSuccess: close, onError: failed }
            )
          }
        />
      )}
    </div>
  )
}

/** Projects that turned out to hold one repository. Clara never merges them itself. */
export function MergeSuggestions({ space }: { space: ClaraSpace }) {
  const pairs = (space.mergeSuggestions ?? []).flatMap(({ projectIDs }) => {
    const [target, from] = projectIDs.map((id) => space.projects.find((item) => item.id === id))
    return target && from ? [{ target, from }] : []
  })
  return pairs.map(({ target, from }) => (
    <SuggestionRow key={`${target.id}:${from.id}`} target={target} from={from} />
  ))
}
