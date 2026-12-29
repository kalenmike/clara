import { useState } from 'react'
import { Button } from './button'
import { NativeDialog } from './native-dialog'

export default function NativeDialogDemo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Open native dialog
      </Button>
      <NativeDialog
        open={open}
        onOpenChange={setOpen}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-popover border border-border bg-popover p-4 text-popover-foreground shadow-lg [&::backdrop]:bg-black/40"
        aria-labelledby="native-dialog-demo-title"
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="native-dialog-demo-title" className="font-heading text-reading font-medium">
              Native dialog
            </h2>
            <p className="text-body text-muted-foreground">
              Rendered in the browser top layer above portalled surfaces.
            </p>
          </div>
          <div className="flex justify-end">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </NativeDialog>
    </>
  )
}
