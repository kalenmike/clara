import { useState } from 'react'
import { cn } from '../lib/utils'
import { Button } from './button'
import { NativeDialog } from './native-dialog'

const nativeDialogSkin =
  'rounded-popover border border-border bg-popover p-4 text-popover-foreground shadow-lg'

function NativeDialogContent({ onClose, titleId }: { onClose?: () => void; titleId?: string }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={titleId} className="font-heading text-reading font-medium">
          Native dialog
        </h2>
        <p className="text-body text-muted-foreground">
          Rendered in the browser top layer above portalled surfaces.
        </p>
      </div>
      <div className="flex justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  )
}

function NativeDialogDemo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Open native dialog
      </Button>
      <NativeDialog
        open={open}
        onOpenChange={setOpen}
        className={cn(
          'm-auto w-[calc(100%-2rem)] max-w-sm [&::backdrop]:bg-black/40',
          nativeDialogSkin
        )}
        aria-labelledby="native-dialog-demo-title"
      >
        <NativeDialogContent titleId="native-dialog-demo-title" onClose={() => setOpen(false)} />
      </NativeDialog>
    </>
  )
}

function NativeDialogOpenState() {
  return (
    <div className={cn('mx-auto w-full max-w-sm', nativeDialogSkin)}>
      <NativeDialogContent />
    </div>
  )
}

export default Object.assign(NativeDialogDemo, {
  states: [{ label: 'Open', render: NativeDialogOpenState }],
})
