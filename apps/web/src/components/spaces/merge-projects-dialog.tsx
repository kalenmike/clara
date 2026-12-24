import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { SpinnerIcon } from '@phosphor-icons/react'

/**
 * Asked whenever a merge is possible, before anything changes. It stays short:
 * what happens, when not to, and that it is final.
 */
export function MergeProjectsDialog({
  name,
  adding = false,
  pending,
  onMerge,
  onKeepSeparate,
  onClose,
}: {
  /** The project that stays. */
  name: string
  /** A folder is being added, rather than two projects already existing. */
  adding?: boolean
  pending: boolean
  onMerge: () => void
  onKeepSeparate: () => void
  onClose: () => void
}) {
  return (
    <Dialog open onOpenChange={(open) => (open || pending ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Merge with {name}?</DialogTitle>
          <DialogDescription>
            {adding
              ? `This folder is a copy of the same repository as ${name}. Merging gives both copies one project, with the same threads and Cases.`
              : 'These projects are copies of the same repository. Merging combines their threads and Cases in one project.'}{' '}
            Your files won’t change.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            Keep them separate if you use each copy for different work, such as development and a
            live deployment.
          </p>
          <p className="font-medium text-foreground">Merging can’t be undone.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onKeepSeparate} disabled={pending}>
            Keep separate
          </Button>
          <Button onClick={onMerge} disabled={pending}>
            {pending && <SpinnerIcon className="size-4 animate-spin" />}
            Merge
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
