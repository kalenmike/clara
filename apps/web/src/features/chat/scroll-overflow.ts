/**
 * Ignore a fractional overflow that would otherwise show a scrollbar for
 * content that visually fits.
 */
export const SCROLL_OVERFLOW_TOLERANCE = 1

export function hasScrollOverflow(scrollHeight: number, clientHeight: number): boolean {
  return scrollHeight - clientHeight > SCROLL_OVERFLOW_TOLERANCE
}
