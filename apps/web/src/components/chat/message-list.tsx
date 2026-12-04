import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDown, ArrowUp } from 'lucide-react'
import type { ClaraModelRef, ClaraSessionMessage } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Separator } from '@clara/ui/components/separator'
import { HiddenActivityRow } from '@/components/chat/hidden-activity-row'
import { MessageItem } from '@/components/chat/message-item'
import { SystemEventRow } from '@/components/chat/system-event-row'
import { stepMessageIndex, type MessageStepDirection } from '@/features/chat/message-navigation'
import { useMessageNavSlot } from '@/features/chat/composer-header-slot'
import { isScrolledToBottom } from '@/features/chat/scroll-position'
import { canForwardMessage } from '@/features/sessions/forward'
import type { TimelineItem } from '@/features/chat/timeline'
import type { Verbosity } from '@/features/chat/verbosity'
import { cn } from '@clara/ui/lib/utils'

/** A second press inside this window turns a step into an edge jump. */
const STEP_TAP_WINDOW = 250

/** Keeps the virtualizer pinned while a thread's opening rows measure. */
const OPEN_SETTLE_THRESHOLD = 80

/**
 * Distances from the end are never negative, so a negative threshold disables
 * resize pinning while leaving the virtualizer's edge anchoring intact.
 */
const NEVER_AT_END = -1

export function MessageList({
  sessionID,
  items,
  streaming,
  verbosity,
  revision,
  historyRevision,
  collapsedIDs,
  pendingMessageIDs,
  hasOlder,
  loadingOlder,
  scrollToEndRequest,
  onLoadOlder,
  onToggleMessage,
  onForkMessage,
  onForwardMessage,
  onEditMessage,
  onUndoMessage,
  undoMessageID,
  undoPending,
  canActOnMessage,
  canEditMessage,
  canFork,
  actionsDisabled,
  modelName,
}: {
  sessionID: string
  items: TimelineItem[]
  streaming: boolean
  verbosity: Verbosity
  revision: number
  historyRevision: number
  collapsedIDs: ReadonlySet<string>
  /** User messages the agent has not received yet. */
  pendingMessageIDs: ReadonlySet<string>
  hasOlder: boolean
  loadingOlder: boolean
  scrollToEndRequest: number
  onLoadOlder: () => void
  onToggleMessage: (id: string) => void
  onForkMessage: (message: ClaraSessionMessage) => void
  onForwardMessage: (message: ClaraSessionMessage, text?: string) => void
  onEditMessage: (message: ClaraSessionMessage) => void
  onUndoMessage: (message: ClaraSessionMessage) => void
  /** The newest prompt, when the harness can take a send back. */
  undoMessageID?: string
  undoPending: boolean
  canActOnMessage: (message: ClaraSessionMessage) => boolean
  canEditMessage: (message: ClaraSessionMessage) => boolean
  canFork: boolean
  actionsDisabled: boolean
  /** Resolve a message's model reference to its catalog display name. */
  modelName?: (model: ClaraModelRef) => string
}) {
  const parentRef = useRef<HTMLDivElement>(null)
  const navSlot = useMessageNavSlot()
  const [showJump, setShowJump] = useState(false)
  const [showUp, setShowUp] = useState(false)
  const [selectingID, setSelectingID] = useState<string | null>(null)
  // Keep the newest edge pinned only until the opening position has painted.
  const [endAnchored, setEndAnchored] = useState(true)
  const anchorKey = useRef<string | null>(null)
  const anchorOffset = useRef(0)
  const openedSession = useRef<string | null>(null)
  const settleFrame = useRef<number | null>(null)
  const mounted = useRef(true)
  const handledScrollRequest = useRef(scrollToEndRequest)
  const stepTimer = useRef<number | null>(null)
  const stepDirection = useRef<MessageStepDirection | null>(null)
  const stepAction = useRef<(direction: MessageStepDirection) => void>(() => {})

  const lastMessageIndex = useMemo(() => {
    for (let index = items.length - 1; index >= 0; index -= 1) {
      if (items[index]?.type === 'message') return index
    }
    return -1
  }, [items])

  const clearStepTimer = useCallback(() => {
    if (stepTimer.current !== null) window.clearTimeout(stepTimer.current)
    stepTimer.current = null
    stepDirection.current = null
  }, [])

  // Selection belongs to one reply at a time and never survives a session change.
  useEffect(() => {
    setSelectingID(null)
    clearStepTimer()
  }, [sessionID, clearStepTimer])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 180,
    overscan: 6,
    getItemKey: (index) => items[index]?.key ?? index,
    // Treat the newest output as the stable edge while a thread settles into
    // place. After that the negative threshold keeps edge anchoring on content
    // changes but stops row measurement from dragging the viewport to the end.
    anchorTo: 'end',
    scrollEndThreshold: endAnchored ? OPEN_SETTLE_THRESHOLD : NEVER_AT_END,
  })

  /** Stop pinning the newest edge; the opening position has been painted. */
  const releaseEndAnchor = () => {
    if (settleFrame.current !== null) {
      cancelAnimationFrame(settleFrame.current)
      settleFrame.current = null
    }
    setEndAnchored(false)
  }

  /** Move to the newest output. */
  const scrollToEnd = () => {
    if (items.length === 0) return
    releaseEndAnchor()
    virtualizer.scrollToEnd()
    setShowJump(false)
    const element = parentRef.current
    setShowUp(element ? element.scrollHeight > element.clientHeight + 1 : false)
  }

  /** Move to the oldest loaded row; the top edge keeps loading older pages. */
  const scrollToTop = () => {
    releaseEndAnchor()
    setShowJump(true)
    setShowUp(false)
    virtualizer.scrollToOffset(0)
  }

  /** Index of the row crossing the top edge of the viewport. */
  const firstVisibleIndex = () => {
    const element = parentRef.current
    if (!element) return -1
    const first = virtualizer.getVirtualItems().find((item) => item.end > element.scrollTop + 1)
    return first?.index ?? -1
  }

  const scrollToItemStart = (index: number) => {
    if (index < 0 || index >= items.length) return
    releaseEndAnchor()
    setShowJump(true)
    setShowUp(index > 0)
    virtualizer.scrollToIndex(index, { align: 'start' })
  }

  /** Step to the next or previous message, or to the edge when none remains. */
  const scrollToMessageStep = (direction: MessageStepDirection) => {
    const current = firstVisibleIndex()
    if (current === -1) {
      if (direction === 'down') scrollToEnd()
      else scrollToTop()
      return
    }

    // A long newest message starts above the viewport at the bottom of the
    // thread. Treat its cut-off header as the step target so the first press
    // reveals it instead of jumping to the previous message.
    const element = parentRef.current
    const row = virtualizer.getVirtualItems().find((item) => item.index === current)
    const topVisible = !element || !row || row.start >= element.scrollTop - 1

    const target = stepMessageIndex(items, current, direction, topVisible)
    if (target === null) {
      if (direction === 'down') scrollToEnd()
      else scrollToTop()
      return
    }
    scrollToItemStart(target)
  }

  // Keep the delayed single step pointed at the newest timeline and measurements.
  stepAction.current = scrollToMessageStep

  /**
   * A single press steps one message after the double-tap window; a second
   * press on the same arrow jumps to the bottom or top immediately.
   */
  const handleStepPress = (direction: MessageStepDirection) => {
    if (stepDirection.current === direction && stepTimer.current !== null) {
      clearStepTimer()
      if (direction === 'down') scrollToEnd()
      else scrollToTop()
      return
    }

    clearStepTimer()
    stepDirection.current = direction
    stepTimer.current = window.setTimeout(() => {
      stepTimer.current = null
      stepDirection.current = null
      stepAction.current(direction)
    }, STEP_TAP_WINDOW)
  }

  const requestOlder = () => {
    if (!hasOlder || loadingOlder) return
    const offset = parentRef.current?.scrollTop ?? 0
    const first = virtualizer.getVirtualItems().find((item) => item.end > offset)
    const item = first ? items[first.index] : undefined
    anchorKey.current = item?.key ?? null
    anchorOffset.current = first ? Math.max(0, offset - first.start) : 0
    onLoadOlder()
  }

  useLayoutEffect(() => {
    const anchor = anchorKey.current
    if (!anchor) return
    anchorKey.current = null
    const index = items.findIndex((item) => item.key === anchor)
    if (index === -1) return
    const target = virtualizer.getOffsetForIndex(index, 'start')
    if (target) virtualizer.scrollToOffset(target[0] + anchorOffset.current)
    else virtualizer.scrollToIndex(index, { align: 'start' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyRevision])

  /**
   * A newly opened thread shows its newest output. Position once per session,
   * before the first paint and without animation, then release the edge so
   * later measurement and streaming never move the view.
   */
  useLayoutEffect(() => {
    if (items.length === 0) return
    if (openedSession.current === sessionID) return

    openedSession.current = sessionID
    setEndAnchored(true)
    // The virtualizer resolves this target against fresh measurements in this
    // same commit, so the end of the thread is on screen when React paints.
    virtualizer.scrollToEnd()
    setShowJump(false)
    const element = parentRef.current
    setShowUp(element ? element.scrollHeight > element.clientHeight + 1 : false)

    if (settleFrame.current !== null) cancelAnimationFrame(settleFrame.current)
    settleFrame.current = requestAnimationFrame(() => {
      settleFrame.current = requestAnimationFrame(() => {
        settleFrame.current = null
        if (mounted.current) setEndAnchored(false)
      })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionID, items.length])

  useEffect(() => {
    if (scrollToEndRequest === handledScrollRequest.current) return
    handledScrollRequest.current = scrollToEndRequest
    scrollToEnd()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollToEndRequest])

  useEffect(
    () => () => {
      clearStepTimer()
    },
    [clearStepTimer]
  )

  /** Refresh the arrow state without moving the viewport. */
  const syncScrollState = useCallback(() => {
    const element = parentRef.current
    if (!element) return
    const bottom = isScrolledToBottom(element.scrollHeight, element.scrollTop, element.clientHeight)
    setShowJump(!bottom)
    setShowUp(element.scrollTop > 0)
  }, [])

  // Content can grow without a scroll event, so keep the arrows honest after
  // new output arrives even though the viewport stays where it is.
  useEffect(() => {
    syncScrollState()
  }, [items.length, revision, syncScrollState])

  const onScroll = () => {
    const element = parentRef.current
    if (!element) return
    if (element.scrollTop < 240) requestOlder()
    syncScrollState()
  }

  return (
    <div className="relative min-h-0 flex-1">
      {loadingOlder && (
        <div className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-full border bg-background/90 px-3 py-1 text-xs text-muted-foreground shadow-sm">
          Loading earlier messages…
        </div>
      )}

      <div
        ref={parentRef}
        onScroll={onScroll}
        onWheel={() => {
          releaseEndAnchor()
          clearStepTimer()
        }}
        onTouchMove={() => {
          releaseEndAnchor()
          clearStepTimer()
        }}
        className="h-full overflow-x-hidden overflow-y-auto pb-4"
      >
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => {
            const entry = items[item.index]
            if (!entry) return null
            const isLast = item.index === items.length - 1
            // Position rows with `top`, never `transform`: a transform on an
            // ancestor shifts the painted position of a sticky descendant away
            // from the offset the browser pins it to, so the message action rail
            // would stick in the wrong place.
            return (
              <div
                key={item.key}
                data-index={item.index}
                ref={virtualizer.measureElement}
                className={cn(
                  'absolute left-0 top-0 w-full',
                  !isLast && 'border-b border-border/60 dark:border-white/15'
                )}
                style={{ top: item.start }}
              >
                {entry.type === 'message' ? (
                  <MessageItem
                    message={entry.message}
                    streaming={streaming && item.index === lastMessageIndex}
                    verbosity={verbosity}
                    usageSummary={entry.usageSummary}
                    displayCost={entry.displayCost}
                    pending={pendingMessageIDs.has(entry.message.id)}
                    collapsed={collapsedIDs.has(entry.message.id)}
                    onUndo={
                      entry.message.id === undoMessageID
                        ? () => onUndoMessage(entry.message)
                        : undefined
                    }
                    undoPending={undoPending}
                    modelName={modelName}
                    actions={
                      canActOnMessage(entry.message)
                        ? {
                            onFork: () => onForkMessage(entry.message),
                            onForward: () => onForwardMessage(entry.message),
                            onEdit: () => onEditMessage(entry.message),
                            onForwardSelection: (text) => onForwardMessage(entry.message, text),
                            onSelect: () =>
                              setSelectingID((current) =>
                                current === entry.message.id ? null : entry.message.id
                              ),
                            canFork,
                            canForward: canForwardMessage(entry.message),
                            canEdit: canEditMessage(entry.message),
                            canSelect:
                              entry.message.type === 'assistant' &&
                              !collapsedIDs.has(entry.message.id) &&
                              canForwardMessage(entry.message),
                            selecting: selectingID === entry.message.id,
                            // A running session never blocks the rail. Forking
                            // and forwarding leave the source untouched, and
                            // editing already interrupts the run when needed.
                            disabled: actionsDisabled,
                          }
                        : undefined
                    }
                    onToggle={() => onToggleMessage(entry.message.id)}
                  />
                ) : entry.type === 'hidden-activity' ? (
                  <HiddenActivityRow />
                ) : (
                  <SystemEventRow event={entry.event} />
                )}
              </div>
            )
          })}
        </div>
      </div>

      {navSlot?.node &&
        createPortal(
          <div role="group" aria-label="Message navigation" className="flex items-center">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={() => handleStepPress('up')}
              disabled={!showUp}
              title="Previous message (double-tap for the top)"
              className="max-md:size-11"
            >
              <ArrowUp className="size-3.5 max-md:size-5" />
              <span className="sr-only">Scroll to previous message; double-tap for the top</span>
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={() => handleStepPress('down')}
              disabled={!showJump}
              title="Next message (double-tap for the bottom)"
              className="max-md:size-11"
            >
              <ArrowDown className="size-3.5 max-md:size-5" />
              <span className="sr-only">Scroll to next message; double-tap for the bottom</span>
            </Button>
            <Separator orientation="vertical" className="mx-1 h-4 max-md:h-5" />
          </div>,
          navSlot.node
        )}
    </div>
  )
}
