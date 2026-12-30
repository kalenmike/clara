import { XIcon } from '@phosphor-icons/react'
import { cn } from '../lib/utils'
import { sheetSurfaceClass } from '../lib/surface-skins'
import { Button } from './button'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from './sheet'

/* Mirrors the right-side SheetContent close control without the safe-area offset. */
const sheetCloseButtonClass = 'absolute top-3 right-3 max-md:size-11'

function ThreadSettingsDetails() {
  return (
    <>
      <SheetHeader>
        <SheetTitle>Thread settings</SheetTitle>
        <SheetDescription>Manage notifications for this thread.</SheetDescription>
      </SheetHeader>
      <p className="px-4 text-body text-muted-foreground">
        You will be notified when an agent finishes a run or needs approval.
      </p>
    </>
  )
}

function SheetDemo() {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline">Open sheet</Button>
      </SheetTrigger>
      <SheetContent side="right">
        <ThreadSettingsDetails />
        <SheetFooter>
          <SheetClose asChild>
            <Button variant="outline">Close</Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

function SheetOpenRightState() {
  return (
    <div className="relative h-72 w-full overflow-hidden rounded-popover border border-border bg-muted/20">
      <Sheet open={false}>
        <div className={cn(sheetSurfaceClass, 'relative ml-auto h-full w-64 max-w-[80%] border-l')}>
          <ThreadSettingsDetails />
          <SheetFooter>
            <Button type="button" variant="outline">
              Close
            </Button>
          </SheetFooter>
          <Button type="button" variant="ghost" size="icon-sm" className={sheetCloseButtonClass}>
            <XIcon className="size-4 max-md:size-5" />
            <span className="sr-only">Close</span>
          </Button>
        </div>
      </Sheet>
    </div>
  )
}

export default Object.assign(SheetDemo, {
  states: [{ label: 'Open · right', render: SheetOpenRightState }],
})
