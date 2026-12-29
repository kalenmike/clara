import { useState } from 'react'
import { Button } from '../components/button'
import { ConfirmDialog } from './confirm-dialog'

export default function ConfirmDialogDemo() {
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
