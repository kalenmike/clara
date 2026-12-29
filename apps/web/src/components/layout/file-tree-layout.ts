/** Row metrics and styles shared by the file tree and the changes tree. */
export const INDENT = 12
export const ROW_PADDING = 4
/** The arrow and its gap, so files line up with the folders beside them. */
const ARROW_WIDTH = 18

export const ROW =
  'flex h-auto w-full items-center justify-start gap-1.5 rounded-md py-1 pr-1.5 text-left text-[11px] font-normal outline-none transition-colors hover:bg-sidebar-accent/60 hover:bg-none! aria-expanded:bg-none! focus-visible:ring-1 focus-visible:ring-ring max-md:py-2 max-md:text-sm'
export const SELECTED = 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'

/** Lines a file or a note up with folder icons at the same depth. */
export function iconStyle(depth: number) {
  return { paddingLeft: ROW_PADDING + depth * INDENT + ARROW_WIDTH }
}
