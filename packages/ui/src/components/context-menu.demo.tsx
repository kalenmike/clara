import { cn } from '../lib/utils'
import {
  menuItemClass,
  menuLabelClass,
  menuSeparatorClass,
  menuSurfaceClass,
} from '../lib/surface-skins'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from './context-menu'

function ContextMenuOpenState() {
  return (
    <div data-slot="context-menu-content" className={cn(menuSurfaceClass, 'w-full max-w-48')}>
      <div data-slot="context-menu-label" className={menuLabelClass}>
        Thread actions
      </div>
      <div data-slot="context-menu-item" data-variant="default" className={menuItemClass}>
        Open
        <ContextMenuShortcut>⌘O</ContextMenuShortcut>
      </div>
      <div data-slot="context-menu-item" data-variant="default" className={menuItemClass}>
        Duplicate
      </div>
      <div data-slot="context-menu-separator" role="separator" className={menuSeparatorClass} />
      <div data-slot="context-menu-item" data-variant="destructive" className={menuItemClass}>
        Archive
      </div>
    </div>
  )
}

function ContextMenuDemo() {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="flex h-28 w-full max-w-xs items-center justify-center rounded-popover border border-dashed border-border bg-muted/40 text-body text-muted-foreground">
          Right-click here
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuLabel>Thread actions</ContextMenuLabel>
        <ContextMenuItem>
          Open
          <ContextMenuShortcut>⌘O</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem>Duplicate</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive">Archive</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

export default Object.assign(ContextMenuDemo, {
  states: [{ label: 'Open', render: ContextMenuOpenState }],
})
