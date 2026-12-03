import { useEffect, useRef, useState, type RefObject } from 'react'
import { hasScrollOverflow } from '@/features/chat/scroll-overflow'

/**
 * How long content must exceed the viewport before a scrollbar appears. This
 * spans the composer's height transition, so shrinking or growing the shell
 * never flashes a bar for content that fits once the shape settles.
 */
const SCROLL_OVERFLOW_SETTLE_MS = 170

/**
 * Whether a scroll container's content exceeds its viewport. Overflow is
 * deferred briefly and cleared immediately, which keeps sub-pixel changes and
 * shape animations from showing a stray scrollbar.
 */
export function useScrollOverflow(ref: RefObject<HTMLElement | null>): boolean {
  const [overflow, setOverflow] = useState(false)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const clearTimer = () => {
      if (timer.current === null) return
      window.clearTimeout(timer.current)
      timer.current = null
    }

    const measure = () => hasScrollOverflow(element.scrollHeight, element.clientHeight)
    const sync = () => {
      if (!measure()) {
        clearTimer()
        setOverflow(false)
        return
      }
      if (timer.current !== null) return
      timer.current = window.setTimeout(() => {
        timer.current = null
        setOverflow(measure())
      }, SCROLL_OVERFLOW_SETTLE_MS)
    }

    sync()

    const resize = new ResizeObserver(sync)
    resize.observe(element)

    // The editor publishes its height through an inline style, while forms and
    // attachments change the child list. Watching both keeps the measurement
    // current without polling.
    const mutations = new MutationObserver(sync)
    mutations.observe(element, {
      attributes: true,
      attributeFilter: ['class', 'hidden', 'style'],
      childList: true,
      subtree: true,
    })

    window.addEventListener('resize', sync)
    return () => {
      resize.disconnect()
      mutations.disconnect()
      window.removeEventListener('resize', sync)
      clearTimer()
    }
  }, [ref])

  return overflow
}
