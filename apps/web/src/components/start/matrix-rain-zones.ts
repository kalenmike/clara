/**
 * Where the rain answers the pointer. The canvas lies behind the center view,
 * so events are judged by the element on top of it:
 *
 * - `data-rain-root` marks the center view; anything outside it is ignored.
 * - `data-rain="none"` marks content that is read or worked in: no reaction.
 * - `data-rain="swipe"` marks placeholder content: swipes pass, clicks do not.
 */
const CONTROLS = 'a, button, input, textarea, select, [role="button"]'

export function canSwipeRain(target: EventTarget | null, root: Element): boolean {
  return rainZone(target, root) !== 'none'
}

export function canPourRain(target: EventTarget | null, root: Element): boolean {
  return rainZone(target, root) === 'open' && !(target as Element).closest(CONTROLS)
}

/** A press on a scrollbar reports the scroller itself as its target. */
export function isOnScrollbar(target: Element, clientX: number): boolean {
  return clientX - target.getBoundingClientRect().left - target.clientLeft >= target.clientWidth
}

function rainZone(target: EventTarget | null, root: Element): 'none' | 'swipe' | 'open' {
  const element = target as Element | null
  if (!element || typeof element.closest !== 'function' || !root.contains(element)) return 'none'
  const mark = element.closest('[data-rain]')?.getAttribute('data-rain')
  return mark === 'none' || mark === 'swipe' ? mark : 'open'
}
