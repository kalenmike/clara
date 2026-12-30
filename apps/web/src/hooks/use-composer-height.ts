import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import {
  clampComposerHeight,
  composerHeightMax,
  composerHeightMin,
  nextComposerHeightOnToggle,
  readComposerHeight,
  readComposerHeightCustom,
  saveComposerHeight,
  saveComposerHeightCustom,
} from '@/lib/storage'
import { designViewportSize, rootScaleFactor } from '@/lib/ui-scale'

const STEP = 16
const LARGE_STEP = 64

type DragState = {
  pointerId: number
  startY: number
  startHeight: number
}

/**
 * Height of the pinned composer. The drag handle sits on its top edge, so
 * moving up grows the dock and moving down shrinks it.
 */
export function useComposerHeight() {
  const [height, setHeight] = useState(readComposerHeight)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<DragState | null>(null)
  const heightRef = useRef(height)

  const maxHeight = useCallback(() => {
    const viewport = designViewportSize()
    return composerHeightMax(viewport.height, viewport.width)
  }, [])
  const minHeight = useCallback(() => composerHeightMin(designViewportSize().width), [])

  // Saving the current height also remembers a custom height so a double-click
  // from the minimum can restore it. Collapsing from a custom height keeps that
  // outgoing height, even when the drag began at a different stored value.
  const persistHeight = useCallback((next: number, previous: number) => {
    saveComposerHeight(next)
    const minimum = composerHeightMin(designViewportSize().width)
    if (next > minimum) {
      saveComposerHeightCustom(next)
    } else if (previous > minimum) {
      saveComposerHeightCustom(previous)
    }
  }, [])

  const applyHeight = useCallback(
    (next: number, persist: boolean) => {
      const viewport = designViewportSize()
      const clamped = clampComposerHeight(next, viewport.height, viewport.width)
      const previous = heightRef.current
      heightRef.current = clamped
      setHeight(clamped)
      if (persist) persistHeight(clamped, previous)
    },
    [persistHeight]
  )

  useEffect(() => {
    if (!dragging) return
    const previousCursor = document.body.style.cursor
    const previousUserSelect = document.body.style.userSelect
    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
    return () => {
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousUserSelect
    }
  }, [dragging])

  useEffect(() => {
    const onResize = () => applyHeight(heightRef.current, false)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [applyHeight])

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: heightRef.current,
    }
    setDragging(true)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = drag.current
    if (!state || state.pointerId !== event.pointerId) return
    const delta = (state.startY - event.clientY) / rootScaleFactor()
    applyHeight(state.startHeight + delta, false)
  }

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const state = drag.current
    if (!state || state.pointerId !== event.pointerId) return
    drag.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    persistHeight(heightRef.current, state.startHeight)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? LARGE_STEP : STEP
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      applyHeight(heightRef.current + step, true)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      applyHeight(heightRef.current - step, true)
    } else if (event.key === 'Home') {
      event.preventDefault()
      applyHeight(minHeight(), true)
    } else if (event.key === 'End') {
      event.preventDefault()
      applyHeight(maxHeight(), true)
    }
  }

  const onDoubleClick = () => {
    const target = nextComposerHeightOnToggle(
      heightRef.current,
      minHeight(),
      readComposerHeightCustom()
    )
    if (target !== null) applyHeight(target, true)
  }

  return {
    height,
    minHeight: minHeight(),
    maxHeight: maxHeight(),
    dragging,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onKeyDown,
      onDoubleClick,
    },
  }
}
