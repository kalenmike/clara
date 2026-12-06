/** How close to the top edge starts a scroll-driven fill pass. */
export const LOAD_OLDER_THRESHOLD = 240

/** Consecutive pages one fill pass may fetch before offering a manual control. */
export const AUTO_FILL_PAGE_LIMIT = 10

/** The outcome of asking for one older history page. */
export type OlderPageResult = 'loaded' | 'busy' | 'exhausted' | 'failed'

/**
 * Decide whether a fill pass should fetch another page. A pass starts near the
 * top edge, but a page made only of hidden steps does not move the viewport or
 * add a row, so the next page must follow without waiting for another scroll.
 */
export function nextFillStep(input: {
  active: boolean
  hasOlder: boolean
  loading: boolean
  pages: number
  visibleBefore: number
  visibleNow: number
}): 'stop' | 'request' | 'stalled' {
  if (!input.active || !input.hasOlder) return 'stop'
  if (input.loading) return 'stop'
  if (input.visibleNow > input.visibleBefore) return 'stop'
  if (input.pages >= AUTO_FILL_PAGE_LIMIT) return 'stalled'
  return 'request'
}

/**
 * The manual row is a fallback, not part of the happy path. It appears only
 * when scrolling cannot drive history loading: the loaded rows already fit the
 * viewport, or a fill pass stopped on its page limit or a failed request.
 */
export function shouldOfferLoadOlder(input: {
  hasOlder: boolean
  stalled: boolean
  overflows: boolean
}): boolean {
  if (!input.hasOlder) return false
  return input.stalled || !input.overflows
}
