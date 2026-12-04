/**
 * A chat scroller counts as at the bottom when no meaningful distance remains.
 * Fractional layout math can leave a sub-pixel gap, so allow a tiny tolerance
 * without treating a deliberately scrolled view as pinned.
 */
export const SCROLL_BOTTOM_TOLERANCE = 2

export function isScrolledToBottom(
  scrollHeight: number,
  scrollTop: number,
  clientHeight: number,
  tolerance = SCROLL_BOTTOM_TOLERANCE
): boolean {
  return scrollHeight - scrollTop - clientHeight <= tolerance
}
