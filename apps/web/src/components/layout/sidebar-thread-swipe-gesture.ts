/** How far a sidebar row moves left to expose its trailing action, in design px. */
export const SWIPE_ACTION_WIDTH = 72

/** Movement before deciding whether a touch is a swipe or a vertical scroll. */
const SWIPE_LOCK_THRESHOLD = 8

/** Flick speed in design pixels per millisecond that snaps a row without distance. */
const SWIPE_VELOCITY_THRESHOLD = 0.35

const OVERSCROLL_RESISTANCE = 0.25
export const MAX_OVERSCROLL = SWIPE_ACTION_WIDTH * OVERSCROLL_RESISTANCE

export type SwipeAxis = 'pending' | 'horizontal' | 'abandoned'

export type SwipePointerDownDecision = 'start' | 'cancel' | 'ignore'

/**
 * Only a primary touch starts a swipe. Another touch while a gesture is active
 * cancels the active gesture instead of starting a second one.
 */
export function resolveSwipePointerDown(input: {
  pointerType: string
  isPrimary: boolean
  button: number
  activePointerId: number | null
}): SwipePointerDownDecision {
  if (input.pointerType !== 'touch') return 'ignore'
  if (input.activePointerId !== null) return 'cancel'
  if (!input.isPrimary || input.button !== 0) return 'ignore'
  return 'start'
}

/**
 * Wait for a small movement, then lock horizontal only when it clearly beats
 * the vertical delta. Otherwise leave the gesture to native scrolling.
 */
export function resolveSwipeAxis(
  deltaX: number,
  deltaY: number,
  threshold = SWIPE_LOCK_THRESHOLD
): SwipeAxis {
  if (Math.hypot(deltaX, deltaY) < threshold) return 'pending'
  return Math.abs(deltaX) > Math.abs(deltaY) ? 'horizontal' : 'abandoned'
}

/** Follow the finger from closed or open, with light resistance past the action. */
export function swipeRevealForDrag(input: {
  startReveal: number
  deltaX: number
  actionWidth?: number
}): number {
  const width = input.actionWidth ?? SWIPE_ACTION_WIDTH
  return clampSwipeReveal(input.startReveal - input.deltaX, width)
}

export function clampSwipeReveal(reveal: number, actionWidth = SWIPE_ACTION_WIDTH): number {
  if (!Number.isFinite(reveal) || reveal <= 0) return 0
  if (reveal <= actionWidth) return reveal
  const over = reveal - actionWidth
  const maxOver = Math.max(0, actionWidth * OVERSCROLL_RESISTANCE)
  return actionWidth + Math.min(over * OVERSCROLL_RESISTANCE, maxOver)
}

/** Fast flicks win over position; otherwise snap at the halfway point. */
export function resolveSwipeOpen(input: {
  reveal: number
  velocityX: number
  actionWidth?: number
  velocityThreshold?: number
}): boolean {
  const width = input.actionWidth ?? SWIPE_ACTION_WIDTH
  const threshold = input.velocityThreshold ?? SWIPE_VELOCITY_THRESHOLD
  if (input.velocityX <= -threshold) return true
  if (input.velocityX >= threshold) return false
  return input.reveal >= width / 2
}
