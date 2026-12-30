/** Long enough for the browser's own scroll animation to report movement. */
export const READER_INPUT_WINDOW = 250

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])

/** Whether a key can scroll the transcript. */
export function isScrollKey(key: string): boolean {
  return SCROLL_KEYS.has(key)
}

export type ScrollBox = {
  scrollTop: number
  /** The box scrolls vertically rather than clipping or growing. */
  scrollable: boolean
}

/**
 * Whether a wheel turned up will move the transcript. Boxes nested between the
 * pointer and the transcript take the wheel first while they can still move.
 */
export function wheelUpMovesTranscript(transcriptTop: number, nested: ScrollBox[]): boolean {
  if (transcriptTop <= 0) return false
  return !nested.some((box) => box.scrollable && box.scrollTop > 0)
}

/** The scroll boxes between an event target and the transcript scroller. */
export function nestedScrollBoxes(target: EventTarget, scroller: Element): ScrollBox[] {
  const boxes: ScrollBox[] = []
  let element = target instanceof Element ? target : null
  while (element && element !== scroller) {
    // Only an element that has moved can take an upward wheel.
    if (element.scrollTop > 0) {
      const { overflowY } = getComputedStyle(element)
      boxes.push({
        scrollTop: element.scrollTop,
        scrollable: overflowY === 'auto' || overflowY === 'scroll',
      })
    }
    element = element.parentElement
  }
  return boxes
}
