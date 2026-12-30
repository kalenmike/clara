import { designPxToRem } from '@/lib/ui-scale'

/** Row metrics shared by the file tree and the changes tree, in design px. */
const INDENT = 12
const ROW_PADDING = 4
/** The arrow and its gap, so files line up with the folders beside them. */
const ARROW_WIDTH = 18
const GUIDE_OFFSET = 6

export const ROW =
  'flex h-auto w-full items-center justify-start gap-1.5 rounded-control py-1 pr-1.5 text-left font-normal outline-none transition-colors hover:bg-sidebar-accent/60 hover:bg-none! aria-expanded:bg-none! focus-visible:ring-1 focus-visible:ring-ring max-md:py-2'
export const SELECTED = 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'

/** Indent a folder row by its depth. */
export function indentStyle(depth: number) {
  return { paddingLeft: designPxToRem(ROW_PADDING + depth * INDENT) }
}

/** Position a guide under the parent folder's arrow. */
export function guideStyle(depth: number) {
  return { left: designPxToRem(ROW_PADDING + (depth - 1) * INDENT + GUIDE_OFFSET) }
}

/** Lines a file or a note up with folder icons at the same depth. */
export function iconStyle(depth: number) {
  return { paddingLeft: designPxToRem(ROW_PADDING + depth * INDENT + ARROW_WIDTH) }
}
