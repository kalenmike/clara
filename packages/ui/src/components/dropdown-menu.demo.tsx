import { cn } from '../lib/utils'
import {
  menuItemClass,
  menuLabelClass,
  menuSeparatorClass,
  menuSurfaceClass,
} from '../lib/surface-skins'
import { Button } from './button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from './dropdown-menu'

function DropdownMenuOpenState() {
  return (
    <div data-slot="dropdown-menu-content" className={cn(menuSurfaceClass, 'w-full max-w-48')}>
      <div data-slot="dropdown-menu-label" className={menuLabelClass}>
        My account
      </div>
      <div data-slot="dropdown-menu-item" data-variant="default" className={menuItemClass}>
        Profile
        <DropdownMenuShortcut>⇧⌘P</DropdownMenuShortcut>
      </div>
      <div data-slot="dropdown-menu-item" data-variant="default" className={menuItemClass}>
        Settings
      </div>
      <div
        data-slot="dropdown-menu-item"
        data-variant="default"
        data-disabled=""
        className={menuItemClass}
      >
        Invite teammates
      </div>
      <div data-slot="dropdown-menu-separator" role="separator" className={menuSeparatorClass} />
      <div data-slot="dropdown-menu-item" data-variant="destructive" className={menuItemClass}>
        Sign out
      </div>
    </div>
  )
}

function DropdownMenuDemo() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">Open menu</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-48" align="start">
        <DropdownMenuLabel>My account</DropdownMenuLabel>
        <DropdownMenuItem>
          Profile
          <DropdownMenuShortcut>⇧⌘P</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem>Settings</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export default Object.assign(DropdownMenuDemo, {
  states: [{ label: 'Open', render: DropdownMenuOpenState }],
})
