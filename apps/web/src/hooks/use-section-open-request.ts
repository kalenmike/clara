import { useEffect, type RefObject } from 'react'

/** A side panel section that a shortcut can open. */
export type SidePanelSection = 'threadInfo' | 'git' | 'toolCalls' | 'files'

/**
 * Opens the section, then on the next frame scrolls to it and reports the
 * request handled. Reporting waits for the scroll because it clears the
 * request, whose cleanup would cancel the frame.
 */
export function fulfillOpenRequest({
  open,
  scroll,
  onHandled,
}: {
  open: () => void
  scroll?: () => void
  onHandled?: () => void
}): () => void {
  open()
  const frame = window.requestAnimationFrame(() => {
    scroll?.()
    onHandled?.()
  })
  return () => window.cancelAnimationFrame(frame)
}

/**
 * Answers a shortcut's request to open a section once. The owner must clear
 * the request in `onHandled`, or the section reopens each time it mounts.
 * Pass stable callbacks.
 */
export function useSectionOpenRequest({
  requested,
  open,
  sectionRef,
  onHandled,
}: {
  requested: boolean | undefined
  open: () => void
  /** Scrolled into view once open. */
  sectionRef?: RefObject<HTMLElement | null>
  onHandled: (() => void) | undefined
}) {
  useEffect(() => {
    if (!requested) return
    return fulfillOpenRequest({
      open,
      scroll: () => sectionRef?.current?.scrollIntoView({ block: 'nearest' }),
      onHandled,
    })
  }, [requested, open, sectionRef, onHandled])
}
