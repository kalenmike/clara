import { isScrolledToBottom, SCROLL_BOTTOM_TOLERANCE } from './scroll-position'

/**
 * The metrics a transcript scroll event can observe. Content and viewport
 * sizes matter because growing or shrinking content can produce a scroll event
 * that is not the reader moving the viewport.
 */
export type ScrollMetrics = {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

export type ScrollFollowState = {
  /** Keep the newest edge in view as content is appended or resized. */
  following: boolean
  /** A scroll we requested is in flight; its position is not reader intent. */
  programmatic: boolean
  last: ScrollMetrics | null
}

export type ScrollObservation = {
  state: ScrollFollowState
  /** Content put the newest edge out of view while we were still following. */
  maintain: boolean
}

/** A thread opens at its newest output and keeps following it. */
export function openScrollFollow(): ScrollFollowState {
  return { following: true, programmatic: false, last: null }
}

/** Explicitly move to the newest output, which also resumes following. */
export function pinScrollFollow(state: ScrollFollowState): ScrollFollowState {
  return { ...state, following: true, programmatic: false }
}

/** Leave following without changing the viewport. */
export function unpinScrollFollow(state: ScrollFollowState): ScrollFollowState {
  return { ...state, following: false }
}

/**
 * Record a scroll we asked for so landing at the bottom is not mistaken for
 * the reader returning there. The caller clears this once the move settles.
 */
export function beginProgrammaticScroll(state: ScrollFollowState): ScrollFollowState {
  return { ...state, programmatic: true }
}

export function endProgrammaticScroll(state: ScrollFollowState): ScrollFollowState {
  return { ...state, programmatic: false }
}

/**
 * Resolve one scroll position. Streaming changes the layout between almost
 * every event, so movement counts as the reader's when they are using a scroll
 * control (`readerActive`) or when the layout held still. Any other movement is
 * layout-driven and keeps the current intent.
 *
 * `paintedEnd` is the furthest scroll position the reader could see. Output that
 * arrived since then must not deny them the bottom they just reached.
 */
export function observeScroll(
  state: ScrollFollowState,
  metrics: ScrollMetrics,
  readerActive: boolean,
  paintedEnd = Infinity
): ScrollObservation {
  const atBottom = isScrolledToBottom(metrics.scrollHeight, metrics.scrollTop, metrics.clientHeight)
  const reachedPaintedEnd =
    readerActive && metrics.scrollTop >= paintedEnd - SCROLL_BOTTOM_TOLERANCE
  const previous = state.last
  const layoutChanged =
    previous !== null &&
    (previous.scrollHeight !== metrics.scrollHeight ||
      previous.clientHeight !== metrics.clientHeight)

  let following = state.following
  if (!state.programmatic && previous && (readerActive || !layoutChanged)) {
    if (following) {
      // Content growth leaves scrollTop alone; moving it up is the reader.
      if (!atBottom && metrics.scrollTop < previous.scrollTop) following = false
    } else if ((atBottom || reachedPaintedEnd) && metrics.scrollTop > previous.scrollTop) {
      // A scroll event from a programmatic move is excluded above; reaching
      // the bottom by scrolling is the reader choosing to follow again.
      following = true
    }
  }

  return {
    state: { ...state, following, last: metrics },
    maintain: following && !atBottom && !state.programmatic,
  }
}
