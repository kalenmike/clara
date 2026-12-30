import { useRef, useState } from 'react'
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react'
import { SpinnerIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import {
  resolveSwipeAxis,
  resolveSwipeOpen,
  resolveSwipePointerDown,
  SWIPE_ACTION_WIDTH,
  swipeRevealForDrag,
  type SwipeAxis,
} from '@/components/layout/sidebar-thread-swipe-gesture'
import { designPxToRem, rootScaleFactor } from '@/lib/ui-scale'

type ActiveGesture = {
  pointerId: number
  startX: number
  startY: number
  startReveal: number
  axis: SwipeAxis
  reveal: number
  lastX: number
  lastTime: number
  velocityX: number
}

export type SidebarThreadSwipeProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  actionLabel: string
  actionAriaLabel?: string
  actionIcon?: ReactNode
  actionPending?: boolean
  actionDisabled?: boolean
  onAction: () => void
  children: ReactNode
}

const CLICK_SUPPRESSION_MS = 500

/**
 * Reveals a trailing action beneath a sidebar thread row on touch swipe. The
 * action is controlled and separate from the row child, so it never nests a
 * button inside the row link and a swipe release never runs it.
 */
export function SidebarThreadSwipe({
  open,
  onOpenChange,
  actionLabel,
  actionAriaLabel = actionLabel,
  actionIcon,
  actionPending = false,
  actionDisabled = false,
  onAction,
  children,
}: SidebarThreadSwipeProps) {
  const gestureRef = useRef<ActiveGesture | null>(null)
  const [dragReveal, setDragReveal] = useState<number | null>(null)
  const suppressClickUntilRef = useRef(0)

  const restingReveal = open ? SWIPE_ACTION_WIDTH : 0
  const reveal = dragReveal ?? restingReveal
  const followingFinger = dragReveal !== null
  const actionHidden = reveal <= 0
  const actionDisabledNow = actionDisabled || actionPending

  function armClickSuppression() {
    suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESSION_MS
  }

  function clearClickSuppression() {
    suppressClickUntilRef.current = 0
  }

  function cancelActiveGesture(element: HTMLElement) {
    const gesture = gestureRef.current
    if (!gesture) return
    gestureRef.current = null
    if (element.hasPointerCapture(gesture.pointerId)) {
      element.releasePointerCapture(gesture.pointerId)
    }
    setDragReveal(null)
    if (gesture.axis === 'horizontal') armClickSuppression()
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    clearClickSuppression()
    const decision = resolveSwipePointerDown({
      pointerType: event.pointerType,
      isPrimary: event.isPrimary,
      button: event.button,
      activePointerId: gestureRef.current?.pointerId ?? null,
    })
    if (decision === 'cancel') {
      cancelActiveGesture(event.currentTarget)
      return
    }
    if (decision !== 'start') return

    const startReveal = open ? SWIPE_ACTION_WIDTH : 0
    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startReveal,
      axis: 'pending',
      reveal: startReveal,
      lastX: event.clientX,
      lastTime: event.timeStamp,
      velocityX: 0,
    }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    if (gesture.axis === 'abandoned') return

    const deltaX = event.clientX - gesture.startX
    const deltaY = event.clientY - gesture.startY

    if (gesture.axis === 'pending') {
      const axis = resolveSwipeAxis(deltaX, deltaY)
      if (axis === 'pending') return
      if (axis === 'abandoned') {
        gesture.axis = 'abandoned'
        return
      }
      gesture.axis = 'horizontal'
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.setPointerCapture(event.pointerId)
      }
    }

    const scale = rootScaleFactor()
    const elapsed = event.timeStamp - gesture.lastTime
    if (elapsed > 0) {
      gesture.velocityX = (event.clientX - gesture.lastX) / elapsed / scale
      gesture.lastX = event.clientX
      gesture.lastTime = event.timeStamp
    }

    const nextReveal = swipeRevealForDrag({
      startReveal: gesture.startReveal,
      deltaX: deltaX / scale,
    })
    gesture.reveal = nextReveal
    setDragReveal(nextReveal)
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    gestureRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (gesture.axis !== 'horizontal') {
      setDragReveal(null)
      return
    }

    const elapsed = event.timeStamp - gesture.lastTime
    if (elapsed > 0) {
      gesture.velocityX = (event.clientX - gesture.lastX) / elapsed / rootScaleFactor()
    }
    const nextOpen = resolveSwipeOpen({
      reveal: gesture.reveal,
      velocityX: gesture.velocityX,
    })
    setDragReveal(null)
    armClickSuppression()
    if (nextOpen !== open) onOpenChange(nextOpen)
  }

  function handlePointerCancel(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    cancelActiveGesture(event.currentTarget)
  }

  function handleLostPointerCapture(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    gestureRef.current = null
    setDragReveal(null)
    if (gesture.axis === 'horizontal') armClickSuppression()
  }

  function handleClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
    if (Date.now() > suppressClickUntilRef.current) return
    event.preventDefault()
    event.stopPropagation()
    clearClickSuppression()
  }

  function handleAction() {
    if (actionDisabledNow) return
    onAction()
  }

  const translateX = reveal === 0 ? 0 : -reveal

  return (
    <div
      className="relative isolate overflow-clip rounded-control"
      style={{ overflowClipMargin: '0.125rem' }}
    >
      <div
        className={cn(
          'relative z-10 bg-sidebar transition-transform duration-200 ease-out motion-reduce:transition-none',
          followingFinger && 'transition-none will-change-transform'
        )}
        style={{
          transform: `translate3d(${designPxToRem(translateX)}, 0, 0)`,
          touchAction: 'pan-y pinch-zoom',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostPointerCapture}
        onClickCapture={handleClickCapture}
      >
        {children}
      </div>
      <div
        className="absolute inset-y-0 right-0 z-0 flex"
        style={{ width: designPxToRem(SWIPE_ACTION_WIDTH) }}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={actionAriaLabel}
          title={actionLabel}
          aria-hidden={actionHidden ? true : undefined}
          aria-busy={actionPending ? true : undefined}
          tabIndex={actionHidden ? -1 : 0}
          disabled={actionDisabledNow}
          onClick={handleAction}
          className={cn(
            'h-full w-full rounded-none rounded-r-control bg-sidebar-accent px-2 font-medium text-sidebar-accent-foreground hover:state-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            actionHidden && 'pointer-events-none'
          )}
        >
          {actionPending ? (
            <SpinnerIcon
              aria-hidden="true"
              className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
            />
          ) : actionIcon ? (
            <span aria-hidden="true" className="inline-flex shrink-0 items-center [&_svg]:size-4">
              {actionIcon}
            </span>
          ) : null}
          <span className="min-w-0 truncate">{actionLabel}</span>
        </Button>
      </div>
    </div>
  )
}
