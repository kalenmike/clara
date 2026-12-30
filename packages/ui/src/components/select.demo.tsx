import { CheckIcon } from '@phosphor-icons/react'
import { cn } from '../lib/utils'
import { selectItemClass, selectLabelClass, selectSurfaceClass } from '../lib/surface-skins'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from './select'

function SelectOpenState() {
  return (
    <div data-slot="select-content" className={cn(selectSurfaceClass, 'w-full min-w-0 max-w-52')}>
      <div data-slot="select-group" className="p-1">
        <div data-slot="select-label" className={selectLabelClass}>
          Harness
        </div>
        <div data-slot="select-item" className={selectItemClass}>
          <span
            data-slot="select-item-indicator"
            className="pointer-events-none absolute right-2 flex size-4 items-center justify-center"
          >
            <CheckIcon className="pointer-events-none" />
          </span>
          <span>Claude Code</span>
        </div>
        <div data-slot="select-item" className={selectItemClass}>
          <span>OpenCode</span>
        </div>
        <div data-slot="select-item" className={selectItemClass}>
          <span>Pi</span>
        </div>
        <div data-slot="select-item" data-disabled="" className={selectItemClass}>
          <span>Antigravity</span>
        </div>
      </div>
    </div>
  )
}

function SelectDemo() {
  return (
    <Select defaultValue="claude">
      <SelectTrigger className="w-52">
        <SelectValue placeholder="Select a harness" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>Harness</SelectLabel>
          <SelectItem value="claude">Claude Code</SelectItem>
          <SelectItem value="opencode">OpenCode</SelectItem>
          <SelectItem value="pi">Pi</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export default Object.assign(SelectDemo, {
  states: [{ label: 'Open', render: SelectOpenState }],
})
