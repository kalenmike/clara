import { useEffect, useState } from 'react'
import type { ClaraProject } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { projectLabel } from '@/features/projects/project-locations'
import { CheckIcon, SpinnerIcon } from '@phosphor-icons/react'

/**
 * Pick the Project for a forwarded thread when more than one active Project can
 * start it. The choice stays in the dialog until Forward is confirmed.
 */
export function ForwardProjectDialog({
  open,
  projects,
  initialProjectID,
  pending,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  projects: readonly ClaraProject[]
  initialProjectID?: string
  pending: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (projectID: string) => void
}) {
  const [selectedID, setSelectedID] = useState(initialProjectID ?? projects[0]?.id ?? '')

  useEffect(() => {
    if (!open) return
    setSelectedID((current) => {
      if (initialProjectID && projects.some((project) => project.id === initialProjectID)) {
        return initialProjectID
      }
      if (projects.some((project) => project.id === current)) return current
      return projects[0]?.id ?? ''
    })
  }, [initialProjectID, open, projects])

  const selected = projects.find((project) => project.id === selectedID) ?? projects[0]
  const canConfirm = Boolean(selected) && !pending

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
    >
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Forward to a Project</DialogTitle>
          <DialogDescription>
            Choose which Project receives the new thread. The message stays editable until you send
            it.
          </DialogDescription>
        </DialogHeader>

        <div
          role="radiogroup"
          aria-label="Project"
          className="-mx-1 max-h-[min(55vh,22rem)] space-y-1 overflow-y-auto px-1"
        >
          {projects.map((project) => {
            const active = project.id === selected?.id
            return (
              <Button
                key={project.id}
                type="button"
                variant="ghost"
                size="sm"
                role="radio"
                aria-checked={active}
                disabled={pending}
                onClick={() => setSelectedID(project.id)}
                className={cn(
                  'flex h-auto w-full items-center justify-start gap-3 rounded-control px-2 py-2 text-left font-normal transition-colors disabled:opacity-60',
                  active ? 'state-selected text-foreground hover:bg-none!' : 'hover:state-hover'
                )}
              >
                <span className="min-w-0 flex-1">
                  <Text as="span" variant="body" weight="medium" className="block truncate">
                    {projectLabel(project)}
                  </Text>
                  <Text as="span" variant="caption" tone="muted" className="block truncate">
                    {project.canonical}
                  </Text>
                </span>
                {active && <CheckIcon className="size-4 shrink-0" aria-hidden />}
              </Button>
            )
          })}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!canConfirm}
            onClick={() => {
              if (selected && !pending) onConfirm(selected.id)
            }}
          >
            {pending && <SpinnerIcon className="size-4 animate-spin" />}
            Forward
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
