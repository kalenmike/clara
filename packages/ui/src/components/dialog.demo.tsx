import { XIcon } from '@phosphor-icons/react'
import { cn } from '../lib/utils'
import { dialogCloseButtonClass, dialogSurfaceClass } from '../lib/surface-skins'
import { Button } from './button'
import { ScrollArea } from './scroll-area'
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

const longList = Array.from({ length: 14 }, (_, index) => `Archived case ${index + 1}`)

function LongDialogDetails() {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Pick an archived case</DialogTitle>
        <DialogDescription>
          The list scrolls inside its frame while the footer stays reachable.
        </DialogDescription>
      </DialogHeader>
      <ScrollArea className="max-h-40 rounded-popover border">
        <ul className="divide-y">
          {longList.map((item) => (
            <li key={item} className="px-3 py-2 text-body">
              {item}
            </li>
          ))}
        </ul>
      </ScrollArea>
    </>
  )
}

function LongDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">Open long dialog</Button>
      </DialogTrigger>
      <DialogContent>
        <LongDialogDetails />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button>Continue</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function LongDialogState() {
  return (
    <Dialog open={false}>
      <div className={cn(dialogSurfaceClass, 'relative mx-auto max-h-80 overflow-y-auto')}>
        <LongDialogDetails />
        <DialogFooter>
          <Button type="button" variant="outline">
            Cancel
          </Button>
          <Button type="button">Continue</Button>
        </DialogFooter>
        <Button type="button" variant="ghost" size="icon-sm" className={dialogCloseButtonClass}>
          <XIcon className="size-4 max-md:size-5" />
          <span className="sr-only">Close</span>
        </Button>
      </div>
    </Dialog>
  )
}

function DialogDemo() {
  return (
    <>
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
      <LongDialog />
    </>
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
  states: [
    { label: 'Open', render: DialogOpenState },
    { label: 'Long content', render: LongDialogState },
  ],
})
