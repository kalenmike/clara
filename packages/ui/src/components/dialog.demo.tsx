import { XIcon } from '@phosphor-icons/react'
import { cn } from '../lib/utils'
import { dialogCloseButtonClass, dialogSurfaceClass } from '../lib/surface-skins'
import { Button } from './button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './dialog'

function EditProfileDetails() {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit profile</DialogTitle>
        <DialogDescription>Update how your name appears to collaborators.</DialogDescription>
      </DialogHeader>
      <p className="text-muted-foreground">
        Changes are saved to this device and synced with your paired hub.
      </p>
    </>
  )
}

function DialogDemo() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button>Edit profile</Button>
      </DialogTrigger>
      <DialogContent>
        <EditProfileDetails />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Close</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button>Save changes</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DialogOpenState() {
  return (
    <Dialog open={false}>
      <div className={cn(dialogSurfaceClass, 'relative mx-auto max-w-sm')}>
        <EditProfileDetails />
        <DialogFooter>
          <Button type="button" variant="outline">
            Close
          </Button>
          <Button type="button">Save changes</Button>
        </DialogFooter>
        <Button type="button" variant="ghost" size="icon-sm" className={dialogCloseButtonClass}>
          <XIcon className="size-4 max-md:size-5" />
          <span className="sr-only">Close</span>
        </Button>
      </div>
    </Dialog>
  )
}

export default Object.assign(DialogDemo, {
  states: [{ label: 'Open', render: DialogOpenState }],
})
