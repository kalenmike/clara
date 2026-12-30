/*
 * Shared skin classes for overlay surfaces. The live components compose these
 * with positioning and animation classes, and the dev UI kit renders its flat
 * state previews from the same strings so the specimens cannot drift.
 */

export const dialogSurfaceClass =
  'flex w-full max-w-[calc(100%-2rem)] flex-col gap-4 rounded-popover bg-popover p-4 text-body text-popover-foreground ring-1 ring-foreground/10 sm:max-w-sm'

export const dialogCloseButtonClass = 'absolute top-2 right-2 z-10 max-md:size-11'

export const sheetSurfaceClass =
  'flex flex-col gap-4 bg-popover bg-clip-padding text-body text-popover-foreground shadow-lg'

export const popoverSurfaceClass =
  'flex w-72 flex-col gap-2.5 rounded-popover bg-popover p-2.5 text-body text-popover-foreground shadow-md ring-1 ring-foreground/10'

export const tooltipSurfaceClass =
  'inline-flex w-fit max-w-xs items-center gap-1.5 rounded-popover bg-popover px-3 py-1.5 text-caption text-popover-foreground shadow-md ring-1 ring-foreground/10 has-data-[slot=kbd]:pr-1.5'

export const hoverCardSurfaceClass =
  'w-64 rounded-popover bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10'

export const menuSurfaceClass =
  'overflow-x-hidden overflow-y-auto rounded-popover bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10'

export const menuItemClass =
  "group/menu-item relative flex cursor-default items-center gap-1.5 rounded-control px-1.5 py-1 text-body outline-hidden select-none not-data-[variant=destructive]:focus:state-selected not-data-[variant=destructive]:focus:text-foreground not-data-[variant=destructive]:focus:**:text-foreground data-inset:pl-7 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-[variant=destructive]:*:[svg]:text-destructive"

export const menuShortcutClass =
  'ml-auto text-caption tracking-widest text-muted-foreground group-focus/menu-item:text-foreground'

export const menuLabelClass =
  'px-1.5 py-1 text-caption font-medium text-muted-foreground data-inset:pl-7'

export const menuSeparatorClass = '-mx-1 my-1 h-px bg-border'

export const selectSurfaceClass =
  'relative min-w-36 overflow-x-hidden overflow-y-auto rounded-popover bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10'

export const selectItemClass =
  "relative flex w-full cursor-default items-center gap-1.5 rounded-control py-1 pr-8 pl-1.5 text-body outline-hidden select-none focus:state-selected focus:text-foreground focus:**:text-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2"

export const selectLabelClass = 'px-1.5 py-1 text-caption text-muted-foreground'
