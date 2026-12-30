import { cn } from '../lib/utils'
import { popoverSurfaceClass } from '../lib/surface-skins'
import { Button } from './button'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from './popover'

function PopoverOpenState() {
  return (
    <div data-slot="popover-content" className={cn(popoverSurfaceClass, 'mx-auto w-full max-w-72')}>
      <PopoverHeader>
        <PopoverTitle>Share thread</PopoverTitle>
        <PopoverDescription>Anyone with the link can view this thread.</PopoverDescription>
      </PopoverHeader>
      <Button size="sm">Copy link</Button>
    </div>
  )
}

function PopoverDemo() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">Open popover</Button>
      </PopoverTrigger>
      <PopoverContent align="start">
        <PopoverHeader>
          <PopoverTitle>Share thread</PopoverTitle>
          <PopoverDescription>Anyone with the link can view this thread.</PopoverDescription>
        </PopoverHeader>
        <Button size="sm">Copy link</Button>
      </PopoverContent>
    </Popover>
  )
}

export default Object.assign(PopoverDemo, {
  states: [{ label: 'Open', render: PopoverOpenState }],
})
