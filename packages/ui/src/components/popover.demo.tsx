import { Button } from './button'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from './popover'

export default function PopoverDemo() {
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
