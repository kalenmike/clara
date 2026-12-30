import { useState } from 'react'
import { CircleNotchIcon } from '@phosphor-icons/react'
import { cn } from '../lib/utils'
import { dialogSurfaceClass } from '../lib/surface-skins'
import { Button } from '../components/button'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/dialog'
import { ConfirmDialog } from './confirm-dialog'

function ConfirmDialogState({ pending }: { pending: boolean }) {
  return (
    <Dialog open={false}>
      <div className={cn(dialogSurfaceClass, 'mx-auto')}>
        <DialogHeader>
          <DialogTitle>Delete project?</DialogTitle>
          <DialogDescription>
            This removes the project and its settings from this space. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" disabled={pending}>
            {pending ? (
              <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {pending ? 'Deleting…' : 'Delete project'}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  )
}

function ConfirmDialogDemo() {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState('No action taken yet.')

  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="destructive" onClick={() => setOpen(true)}>
        Delete project
      </Button>
      <p className="text-body text-muted-foreground">{status}</p>
      <ConfirmDialog
        open={open}
        title="Delete project?"
        description="This removes the project and its settings from this space. This cannot be undone."
        confirmLabel="Delete project"
        pendingLabel="Deleting…"
        danger
        onOpenChange={setOpen}
        onConfirm={() => {
          setOpen(false)
          setStatus('Project deleted.')
        }}
      />
    </div>
  )
}

function ConfirmDialogDangerState() {
  return <ConfirmDialogState pending={false} />
}

function ConfirmDialogPendingState() {
  return <ConfirmDialogState pending />
}

const ConfirmDialogDemoWithStates = Object.assign(ConfirmDialogDemo, {
  states: [
    { label: 'Danger', render: ConfirmDialogDangerState },
    { label: 'Pending', render: ConfirmDialogPendingState },
  ],
})

export default ConfirmDialogDemoWithStates
