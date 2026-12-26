/**
 * The right panel only stays open across a breakpoint change while the window
 * still docks it. Shrinking below the docked layout closes the panel instead of
 * leaving the narrow full-width sheet over the thread.
 */
export function sidePanelOpenForLayout(open: boolean, isDesktop: boolean): boolean {
  return isDesktop && open
}
