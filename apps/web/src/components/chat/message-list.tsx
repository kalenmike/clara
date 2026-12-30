import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { PendingPromptState } from '@/features/chat/pending-prompts'
import type { ClaraModelRef, ClaraThreadMessage } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { Separator } from '@clara/ui/components/separator'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { HiddenActivityRow } from '@/components/chat/hidden-activity-row'
import type { MessageStar } from '@/components/chat/message-actions'
import { MessageItem } from '@/components/chat/message-item'
import { SystemEventRow } from '@/components/chat/system-event-row'
import {
  LOAD_OLDER_THRESHOLD,
  nextFillStep,
  shouldOfferLoadOlder,
  type OlderPageResult,
} from '@/features/chat/history-fill'
import { stepMessageIndex, type MessageStepDirection } from '@/features/chat/message-navigation'
import { useMessageNavSlot } from '@/features/chat/composer-header-slot'
import { useMessageTextSize } from '@/features/chat/use-message-text-size'
import { hasScrollOverflow } from '@/features/chat/scroll-overflow'
import { isScrolledToBottom, SCROLL_BOTTOM_TOLERANCE } from '@/features/chat/scroll-position'
import {
  beginProgrammaticScroll,
  endProgrammaticScroll,
  observeScroll,
  openScrollFollow,
  pinScrollFollow,
  unpinScrollFollow,
} from '@/features/chat/scroll-follow'
import {
  isScrollKey,
  nestedScrollBoxes,
  READER_INPUT_WINDOW,
  wheelUpMovesTranscript,
} from '@/features/chat/scroll-input'
import { canForwardMessage } from '@/features/threads/forward'
import { starID } from '@/features/chat/starred-timeline'
import { messageSpeechFor } from '@/features/voice-output/message-speech'
import type { TimelineItem } from '@/features/chat/timeline'
import { timelineSender } from '@/features/chat/timeline-sender'
import { toolCallRowIndex, type ToolCallTarget } from '@/features/chat/tool-calls'
import type { Verbosity } from '@/features/chat/verbosity'
import { cn } from '@clara/ui/lib/utils'
import { ArrowDownIcon, ArrowUpIcon, CaretUpIcon } from '@phosphor-icons/react'

/** A second press inside this window turns a step into an edge jump. */
const STEP_TAP_WINDOW = 250

/**
 * Distances from the end are never negative, so a negative threshold disables
 * resize pinning while leaving the virtualizer's edge anchoring intact.
 */
const NEVER_AT_END = -1

/** Frames a tool call reveal may take, and how many must hold still to end it. */
const REVEAL_MAX_FRAMES = 40
const REVEAL_STABLE_FRAMES = 3

export function MessageList({
  threadID,
  items,
  streaming,
  verbosity,
  revision,
  historyRevision,
  collapsedIDs,
  pendingStates,
  hasOlder,
  loadingOlder,
  scrollToEndRequest,
  onLoadOlder,
  onToggleMessage,
  onForkMessage,
  onForwardMessage,
  onAddSelection,
  onEditMessage,
  onUndoMessage,
  undoMessageID,
  undoPending,
  canActOnMessage,
  canEditMessage,
  canFork,
  actionsDisabled,
  modelName,
  directory,
  findTarget,
  findOpen = false,
  onVisibleRowKeyChange,
  onRevealMessage,
  toolCallTarget,
  onToolCallRevealed,
  starredIDs,
  onToggleStar,
  speechEnabled = false,
  speakingMessageID,
  onToggleSpeech,
  filtered = false,
  emptyNotice,
}: {
  threadID: string
  items: TimelineItem[]
  streaming: boolean
  verbosity: Verbosity
  revision: number
  historyRevision: number
  collapsedIDs: ReadonlySet<string>
  /** Prompts the harness has not accepted yet, by message ID. */
  pendingStates: ReadonlyMap<string, PendingPromptState>
  hasOlder: boolean
  loadingOlder: boolean
  scrollToEndRequest: number
  onLoadOlder: () => Promise<OlderPageResult>
  onToggleMessage: (id: string) => void
  onForkMessage: (message: ClaraThreadMessage) => void
  onForwardMessage: (message: ClaraThreadMessage, text?: string) => void
  /** Add a selected slice of a reply to the current composer. */
  onAddSelection: (text: string) => void
  onEditMessage: (message: ClaraThreadMessage) => void
  onUndoMessage: (message: ClaraThreadMessage) => void
  /** The newest prompt, when the harness can take a send back. */
  undoMessageID?: string
  undoPending: boolean
  canActOnMessage: (message: ClaraThreadMessage) => boolean
  canEditMessage: (message: ClaraThreadMessage) => boolean
  canFork: boolean
  actionsDisabled: boolean
  /** Resolve a message's model reference to its catalog display name. */
  modelName?: (model: ClaraModelRef) => string
  /** The thread directory used to shorten tool paths in collapsed summaries. */
  directory?: string
  /** The active find result, if the transcript should reveal it. */
  findTarget?: { messageID: string; matchID: string } | null
  /** Leave room so the find bar never hides the newest lines on wider screens. */
  findOpen?: boolean
  /** Report the row crossing the top edge so find can start near the reader. */
  onVisibleRowKeyChange?: (key: string | null) => void
  /** Expand a collapsed message before scrolling its active find mark into view. */
  onRevealMessage?: (messageID: string) => void
  /** The tool call selected in the side panel, until it has been revealed. */
  toolCallTarget?: ToolCallTarget | null
  onToolCallRevealed?: () => void
  starredIDs: ReadonlySet<string>
  /** Omitted while the hub cannot store stars. */
  onToggleStar?: (id: string) => void
  /** Voice output can speak assistant replies right now. */
  speechEnabled?: boolean
  speakingMessageID?: string | null
  onToggleSpeech?: (message: ClaraThreadMessage) => void
  /** `items` is a temporary subset; the reading position returns afterwards. */
  filtered?: boolean
  /** Said in place of the rows when a filter leaves none. */
  emptyNotice?: string
}) {
  const parentRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const navSlot = useMessageNavSlot()
  const { size: messageTextSize } = useMessageTextSize()
  const [showJump, setShowJump] = useState(false)
  const [showUp, setShowUp] = useState(false)
  const [selectingID, setSelectingID] = useState<string | null>(null)
  const follow = useRef(openScrollFollow())
  const programmaticFrame = useRef<number | null>(null)
  /** Where the finger last turned back, so each reversal is judged afresh. */
  const touchTurnY = useRef<number | null>(null)
  /** The end of the scroll range as last laid out for paint. */
  const paintedEnd = useRef(Infinity)
  /**
   * When the reader last used a scroll control, whether they hold the scrollbar,
   * and whether that control was the End key.
   */
  const readerInput = useRef({ at: -Infinity, scrollbar: false, toEnd: false })
  const anchorKey = useRef<string | null>(null)
  const anchorOffset = useRef(0)
  const openedThread = useRef<string | null>(null)
  const mounted = useRef(true)
  const handledScrollRequest = useRef(scrollToEndRequest)
  const stepTimer = useRef<number | null>(null)
  const stepDirection = useRef<MessageStepDirection | null>(null)
  const stepAction = useRef<(direction: MessageStepDirection) => void>(() => {})
  const handledFindMatch = useRef<string | null>(null)
  const revealFrame = useRef<number | null>(null)
  const [fillStalled, setFillStalled] = useState(false)
  const [overflows, setOverflows] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const wasFiltered = useRef(filtered)
  /** The top row of the unfiltered transcript, kept up to date by scrolling. */
  const readingPosition = useRef<{ key: string; offset: number } | null>(null)
  const restoreFrame = useRef<number | null>(null)
  /** The last match revealed while filtered, shown in context afterwards. */
  const filteredMatch = useRef<string | null>(null)
  const handledHistoryRevision = useRef(historyRevision)
  /** One scroll- or click-driven pass over consecutive older pages. */
  const fill = useRef({ active: false, pages: 0, inFlight: false, visibleBefore: 0 })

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

  // Selection belongs to one reply at a time and never survives a thread change.
  useEffect(() => {
    setSelectingID(null)
    clearStepTimer()
    fill.current = { active: false, pages: 0, inFlight: false, visibleBefore: 0 }
    setFillStalled(false)
  }, [threadID, clearStepTimer])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (programmaticFrame.current !== null) {
        cancelAnimationFrame(programmaticFrame.current)
        programmaticFrame.current = null
      }
    }
  }, [])

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 180,
    overscan: 6,
    getItemKey: (index) => items[index]?.key ?? index,
    // Content anchoring stays inside the virtualizer; the follow state below
    // decides when the newest edge itself should track appended output.
    anchorTo: 'end',
    scrollEndThreshold: NEVER_AT_END,
  })

  const cancelRestore = () => {
    if (restoreFrame.current !== null) cancelAnimationFrame(restoreFrame.current)
    restoreFrame.current = null
  }

  const endProgrammaticMove = () => {
    if (programmaticFrame.current !== null) {
      cancelAnimationFrame(programmaticFrame.current)
      programmaticFrame.current = null
    }
    follow.current = endProgrammaticScroll(follow.current)
  }

  /** Mark a requested scroll so landing at the end is not reader intent. */
  const beginProgrammaticMove = () => {
    if (programmaticFrame.current !== null) cancelAnimationFrame(programmaticFrame.current)
    follow.current = beginProgrammaticScroll(follow.current)
    programmaticFrame.current = requestAnimationFrame(() => {
      programmaticFrame.current = requestAnimationFrame(() => {
        programmaticFrame.current = null
        if (mounted.current) follow.current = endProgrammaticScroll(follow.current)
      })
    })
  }

  /**
   * Stop following. The virtualizer keeps chasing a requested end for several
   * frames, so drop that target too or it pulls the reader back down.
   */
  const releaseFollow = useCallback(() => {
    follow.current = unpinScrollFollow(follow.current)
    virtualizer.cancelScroll()
  }, [virtualizer])

  /** Read the viewport, and stop chasing the end once the reader leaves it. */
  const observeViewport = useCallback(
    (element: HTMLElement) => {
      const input = readerInput.current
      const wasFollowing = follow.current.following
      const observation = observeScroll(
        follow.current,
        {
          scrollTop: element.scrollTop,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
        },
        input.scrollbar || performance.now() - input.at < READER_INPUT_WINDOW,
        // End aims for the bottom as it was when pressed, which output streaming
        // in the meantime leaves behind. Any movement it causes is the return.
        input.toEnd ? 0 : paintedEnd.current
      )
      follow.current = observation.state
      if (wasFollowing && !observation.state.following) releaseFollow()
      return observation
    },
    [releaseFollow]
  )

  /** Move the viewport deliberately without arming a bottom pin. */
  const navigateAway = () => {
    cancelRestore()
    endProgrammaticMove()
    releaseFollow()
    beginProgrammaticMove()
  }

  /** Return to the newest output and keep following it. */
  const followEnd = () => {
    endProgrammaticMove()
    follow.current = pinScrollFollow(follow.current)
  }

  /** Keep a pinned view at the end after content or viewport changes. */
  const maintainFollow = useCallback(() => {
    if (!follow.current.following) return
    const element = parentRef.current
    if (!element) return
    if (isScrolledToBottom(element.scrollHeight, element.scrollTop, element.clientHeight)) return
    // A render can land after the reader moved but before the scroll event.
    if (!observeViewport(element).maintain) return
    virtualizer.scrollToEnd()
    // Judge the reader's next move from where this write left the view, not
    // from the last scroll event.
    const { last } = follow.current
    if (last) {
      follow.current = { ...follow.current, last: { ...last, scrollTop: element.scrollTop } }
    }
  }, [observeViewport, virtualizer])

  /** Move to the newest output. */
  const scrollToEnd = () => {
    if (items.length === 0) return
    followEnd()
    virtualizer.scrollToEnd()
    setShowJump(false)
    const element = parentRef.current
    setShowUp(element ? element.scrollHeight > element.clientHeight + 1 : false)
  }

  /** Move to the oldest loaded row; the top edge keeps loading older pages. */
  const scrollToTop = () => {
    navigateAway()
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
    navigateAway()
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

  /**
   * Ask for one older page, anchoring the row at the top edge so a page with
   * visible rows never jumps the viewport. The page count belongs to the fill
   * pass, not to individual scroll events.
   */
  const requestPage = useCallback(() => {
    const offset = parentRef.current?.scrollTop ?? 0
    const first = virtualizer.getVirtualItems().find((item) => item.end > offset)
    const item = first ? itemsRef.current[first.index] : undefined
    anchorKey.current = item?.key ?? null
    anchorOffset.current = first ? Math.max(0, offset - first.start) : 0

    const state = fill.current
    state.pages += 1
    state.visibleBefore = itemsRef.current.length
    state.inFlight = true
    void onLoadOlder().then((result) => {
      state.inFlight = false
      if (result === 'loaded') return
      state.active = false
      if (result === 'failed') setFillStalled(true)
    })
  }, [onLoadOlder, virtualizer])

  /** Start a fresh fill pass, either from the top edge or the manual row. */
  const startFill = useCallback(() => {
    const state = fill.current
    if (!hasOlder || loadingOlder || state.active || state.inFlight) return
    releaseFollow()
    state.active = true
    state.pages = 0
    setFillStalled(false)
    requestPage()
  }, [hasOlder, loadingOlder, releaseFollow, requestPage])

  /**
   * A hidden-only page adds no row, so the viewport stays put and no further
   * scroll event arrives. Continue the pass until visible content appears or
   * the page limit hands control to the manual row.
   */
  useEffect(() => {
    const state = fill.current
    // A reset or revert can drop the cursor without a page landing.
    if (!hasOlder) {
      state.active = false
      setFillStalled(false)
      handledHistoryRevision.current = historyRevision
      return
    }
    if (historyRevision === handledHistoryRevision.current) return
    if (!state.active) {
      handledHistoryRevision.current = historyRevision
      return
    }
    if (loadingOlder) return
    handledHistoryRevision.current = historyRevision

    const step = nextFillStep({
      active: state.active,
      hasOlder,
      loading: loadingOlder,
      pages: state.pages,
      visibleBefore: state.visibleBefore,
      visibleNow: items.length,
    })
    if (step === 'request') {
      requestPage()
      return
    }
    state.active = false
    setFillStalled(step === 'stalled')
  }, [historyRevision, hasOlder, loadingOlder, items.length, requestPage])

  /** A view that cannot scroll needs the manual row to reach older history. */
  useLayoutEffect(() => {
    const element = parentRef.current
    const root = rootRef.current
    if (!element || !root) return
    // Compare content against the whole list area, not the shrunken scroller.
    // Otherwise the fallback row's own height can flip the measurement back and
    // forth with the row it controls.
    const measure = () => {
      setOverflows(hasScrollOverflow(element.scrollHeight, root.clientHeight))
      maintainFollow()
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      paintedEnd.current = element.scrollHeight - element.clientHeight
      measure()
    })
    observer.observe(element)
    if (contentRef.current) observer.observe(contentRef.current)
    return () => observer.disconnect()
  }, [historyRevision, items.length, hasOlder, maintainFollow])

  useLayoutEffect(() => {
    maintainFollow()
  })

  const showLoadOlder = shouldOfferLoadOlder({ hasOlder, stalled: fillStalled, overflows })

  useLayoutEffect(() => {
    const anchor = anchorKey.current
    if (!anchor) return
    anchorKey.current = null
    const index = items.findIndex((item) => item.key === anchor)
    if (index === -1) return
    releaseFollow()
    beginProgrammaticMove()
    const target = virtualizer.getOffsetForIndex(index, 'start')
    if (target) virtualizer.scrollToOffset(target[0] + anchorOffset.current)
    else virtualizer.scrollToIndex(index, { align: 'start' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyRevision])

  /** A thread starts with no carry-over intent from the previous one. */
  useLayoutEffect(() => {
    if (restoreFrame.current !== null) {
      cancelAnimationFrame(restoreFrame.current)
      restoreFrame.current = null
    }
    if (programmaticFrame.current !== null) {
      cancelAnimationFrame(programmaticFrame.current)
      programmaticFrame.current = null
    }
    follow.current = openScrollFollow()
  }, [threadID])

  /**
   * A newly opened thread shows its newest output. Position once per thread,
   * before the first paint and without animation. Later content stays in view
   * only while the reader is still following the end.
   */
  useLayoutEffect(() => {
    if (items.length === 0) return
    if (openedThread.current === threadID) return

    openedThread.current = threadID
    followEnd()
    // The virtualizer resolves this target against fresh measurements in this
    // same commit, so the end of the thread is on screen when React paints.
    virtualizer.scrollToEnd()
    setShowJump(false)
    const element = parentRef.current
    setShowUp(element ? element.scrollHeight > element.clientHeight + 1 : false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadID, items.length])

  /**
   * A filter swaps the rows, so it opens at its newest one. Afterwards the
   * reader lands on the match they were on, or back where they were before.
   */
  useLayoutEffect(() => {
    if (wasFiltered.current === filtered) return
    wasFiltered.current = filtered
    handledFindMatch.current = null
    fill.current.active = false
    anchorKey.current = null
    cancelRestore()
    endProgrammaticMove()
    if (filtered) {
      filteredMatch.current = null
      followEnd()
      if (items.length > 0) virtualizer.scrollToEnd()
      return
    }

    navigateAway()
    // The reveal effect below scrolls to a match that is still active.
    if (findTarget) return
    const match = items.findIndex(
      (item) => item.type === 'message' && item.message.id === filteredMatch.current
    )
    if (match !== -1) {
      virtualizer.scrollToIndex(match, { align: 'center' })
      return
    }
    const position = readingPosition.current
    const index = position ? items.findIndex((item) => item.key === position.key) : -1
    if (!position || index === -1) return
    const target = virtualizer.getOffsetForIndex(index, 'start')
    if (target) virtualizer.scrollToOffset(target[0] + position.offset)
    else virtualizer.scrollToIndex(index, { align: 'start' })

    // Pages loaded by the filter are unmeasured, so keep correcting the row
    // until it holds still. A reader who scrolls first takes over.
    let frames = 0
    let stable = 0
    const settle = () => {
      frames += 1
      const scroller = parentRef.current
      const row = scroller?.querySelector(`[data-index="${index}"]`)
      if (scroller && row) {
        const top = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top
        const drift = top + position.offset
        stable = Math.abs(drift) < 1 ? stable + 1 : 0
        if (stable === 0) {
          beginProgrammaticMove()
          virtualizer.scrollToOffset(scroller.scrollTop + drift)
        }
      }
      restoreFrame.current =
        stable >= REVEAL_STABLE_FRAMES || frames >= REVEAL_MAX_FRAMES
          ? null
          : requestAnimationFrame(settle)
    }
    restoreFrame.current = requestAnimationFrame(settle)
    return cancelRestore
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered])

  useEffect(() => {
    if (filtered && findTarget) filteredMatch.current = findTarget.messageID
  }, [filtered, findTarget])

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
    const first = firstVisibleIndex()
    const key = first >= 0 ? (items[first]?.key ?? null) : null
    onVisibleRowKeyChange?.(key)
    if (filtered || !key || restoreFrame.current !== null) return
    // Just after a jump the rendered rows can still be those of the old place.
    const row = virtualizer.getVirtualItems().find((item) => item.index === first)
    if (!row || row.start > element.scrollTop + 1) return
    readingPosition.current = { key, offset: Math.max(0, element.scrollTop - row.start) }
    // firstVisibleIndex reads the current virtualizer rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, items, onVisibleRowKeyChange])

  // Content can grow without a scroll event, so keep the arrows honest after
  // new output arrives even though the viewport stays where it is.
  useEffect(() => {
    syncScrollState()
  }, [items.length, revision, syncScrollState])

  /**
   * Reveal the active find result. Expansion and measurement may take a few
   * frames, so wait for the painted mark inside the row instead of guessing a
   * timeout, then scroll both the transcript and any clipped code container.
   */
  useEffect(() => {
    if (!findTarget) {
      handledFindMatch.current = null
      if (revealFrame.current !== null) {
        cancelAnimationFrame(revealFrame.current)
        revealFrame.current = null
      }
      return
    }
    if (handledFindMatch.current === findTarget.matchID) return

    const index = items.findIndex(
      (item) => item.type === 'message' && item.message.id === findTarget.messageID
    )
    if (index === -1) return

    onRevealMessage?.(findTarget.messageID)
    navigateAway()
    setShowJump(true)
    setShowUp(index > 0)
    virtualizer.scrollToIndex(index, { align: 'center' })

    let attempts = 0
    const reveal = () => {
      const row = parentRef.current?.querySelector(`[data-index="${index}"]`)
      const mark = row?.querySelector('[data-find-match][data-find-current="true"]')
      if (mark instanceof HTMLElement) {
        beginProgrammaticMove()
        mark.scrollIntoView({ block: 'center', inline: 'nearest' })
        handledFindMatch.current = findTarget.matchID
        revealFrame.current = null
        return
      }
      attempts += 1
      if (attempts >= 24 || !mounted.current) {
        revealFrame.current = null
        return
      }
      revealFrame.current = requestAnimationFrame(reveal)
    }
    revealFrame.current = requestAnimationFrame(reveal)

    return () => {
      if (revealFrame.current !== null) {
        cancelAnimationFrame(revealFrame.current)
        revealFrame.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsedIDs, findTarget, items, revision, virtualizer])

  /**
   * Reveal the tool call selected in the side panel. Unfolding the message and
   * its card resizes the row, so keep centering the card until it holds still.
   */
  useEffect(() => {
    if (!toolCallTarget) return
    const index = toolCallRowIndex(items, toolCallTarget)
    if (index === -1) {
      onToolCallRevealed?.()
      return
    }

    onRevealMessage?.(toolCallTarget.messageID)
    navigateAway()
    virtualizer.scrollToIndex(index, { align: 'start' })

    const { toolID } = toolCallTarget
    let frames = 0
    let stable = 0
    let previousTop: number | null = null
    let frame = requestAnimationFrame(function settle() {
      frames += 1
      const scroller = parentRef.current
      const row = scroller?.querySelector(`[data-index="${index}"]`)
      const card = toolID && row?.querySelector(`[data-tool-call="${CSS.escape(toolID)}"]`)
      if (scroller && card) {
        const view = scroller.getBoundingClientRect()
        const box = card.getBoundingClientRect()
        stable = previousTop !== null && Math.abs(box.top - previousTop) < 1 ? stable + 1 : 0
        previousTop = box.top
        // Go through the virtualizer so its own pending scroll is replaced.
        const offset = box.top + box.height / 2 - (view.top + view.height / 2)
        if (Math.abs(offset) >= 1) {
          beginProgrammaticMove()
          virtualizer.scrollToOffset(scroller.scrollTop + offset)
        }
      }
      if (stable >= REVEAL_STABLE_FRAMES || frames >= REVEAL_MAX_FRAMES) {
        onToolCallRevealed?.()
        return
      }
      frame = requestAnimationFrame(settle)
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolCallTarget, items, virtualizer])

  /** Every delivered row can be starred; a prompt still waiting cannot. */
  const starFor = (item: TimelineItem): MessageStar | undefined => {
    const id = starID(item)
    if (!id || !onToggleStar) return undefined
    if (item.type === 'message' && !canActOnMessage(item.message)) return undefined
    return { starred: starredIDs.has(id), onToggle: () => onToggleStar(id) }
  }

  /** The reader took hold of the view, so nothing else may keep moving it. */
  const takeOver = () => {
    readerInput.current = { at: performance.now(), scrollbar: false, toEnd: false }
    cancelRestore()
    endProgrammaticMove()
    clearStepTimer()
    if (revealFrame.current !== null) {
      cancelAnimationFrame(revealFrame.current)
      revealFrame.current = null
    }
    if (findTarget) handledFindMatch.current = findTarget.matchID
    if (toolCallTarget) onToolCallRevealed?.()
    // A target other than the followed end belongs to an abandoned move.
    if (!follow.current.following) virtualizer.cancelScroll()
  }

  // Scroll keys act on the transcript even while focus sits outside it, and a
  // scrollbar drag can end without a pointerup.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isScrollKey(event.key)) return
      readerInput.current = {
        at: performance.now(),
        scrollbar: false,
        toEnd: event.key === 'End',
      }
    }
    const release = () => {
      if (!readerInput.current.scrollbar) return
      readerInput.current = { at: performance.now(), scrollbar: false, toEnd: false }
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.buttons === 0) release()
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    window.addEventListener('pointermove', onPointerMove, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
      window.removeEventListener('pointermove', onPointerMove, true)
    }
  }, [])

  const onScroll = () => {
    const element = parentRef.current
    if (!element) return
    if (observeViewport(element).maintain) {
      maintainFollow()
      syncScrollState()
      return
    }
    if (element.scrollTop < LOAD_OLDER_THRESHOLD) {
      startFill()
    } else if (fill.current.active && !fill.current.inFlight) {
      fill.current.active = false
      setFillStalled(false)
    }
    syncScrollState()
  }

  return (
    <div
      ref={rootRef}
      data-message-text-size={messageTextSize}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      {showLoadOlder && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-rain="none"
          onClick={startFill}
          disabled={loadingOlder}
          className="w-full shrink-0 justify-center gap-1.5 rounded-none border-b border-border/60 py-2 font-medium text-muted-foreground dark:border-white/15"
        >
          <CaretUpIcon className="size-3.5" />
          {loadingOlder ? 'Loading earlier messages…' : 'Load earlier messages'}
        </Button>
      )}
      {loadingOlder && !showLoadOlder && (
        <Text
          as="div"
          variant="caption"
          tone="muted"
          className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-popover border bg-background/90 px-3 py-1 shadow-sm"
        >
          Loading earlier messages…
        </Text>
      )}
      {emptyNotice && items.length === 0 && (
        <Text
          as="p"
          role="status"
          tone="muted"
          className="pointer-events-none absolute inset-x-0 top-1/3 px-6 text-center"
        >
          {emptyNotice}
        </Text>
      )}

      <div
        ref={parentRef}
        onScroll={onScroll}
        onWheel={(event) => {
          // A pinch on a trackpad zooms the page.
          if (event.ctrlKey || event.deltaY === 0) return
          takeOver()
          const element = event.currentTarget
          if (event.deltaY < 0) {
            const nested = nestedScrollBoxes(event.target, element)
            if (wheelUpMovesTranscript(element.scrollTop, nested)) releaseFollow()
          } else if (
            element.scrollTop >= paintedEnd.current - SCROLL_BOTTOM_TOLERANCE ||
            isScrolledToBottom(element.scrollHeight, element.scrollTop, element.clientHeight)
          ) {
            // Already at the end, so no scroll event will report the return.
            follow.current = pinScrollFollow(follow.current)
          }
        }}
        onPointerDown={(event) => {
          // Only the scrollbar and empty space report the scroller itself.
          if (event.pointerType === 'touch' || event.target !== event.currentTarget) return
          takeOver()
          readerInput.current.scrollbar = true
        }}
        onTouchStart={(event) => {
          touchTurnY.current = event.touches[0]?.clientY ?? null
        }}
        onTouchMove={(event) => {
          takeOver()
          const y = event.touches[0]?.clientY
          if (y === undefined) return
          if (touchTurnY.current === null || y < touchTurnY.current) touchTurnY.current = y
          else if (y - touchTurnY.current > 4 && event.currentTarget.scrollTop > 0) releaseFollow()
        }}
        onTouchEnd={() => {
          touchTurnY.current = null
        }}
        onTouchCancel={() => {
          touchTurnY.current = null
        }}
        // The mirrored gutter keeps the scrollbar from pushing the rows off the
        // center line they share with the header.
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-none md:[scrollbar-gutter:stable_both-edges]"
      >
        <div
          ref={contentRef}
          className="relative w-full"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const entry = items[item.index]
            if (!entry) return null
            const star = starFor(entry)
            const speech =
              speechEnabled && onToggleSpeech && entry.type === 'message'
                ? messageSpeechFor({
                    message: entry.message,
                    available: true,
                    speakingMessageID,
                    onToggle: onToggleSpeech,
                  })
                : undefined
            const next = items[item.index + 1]
            const grouped = next && timelineSender(next) === timelineSender(entry)
            return (
              <div
                key={item.key}
                data-index={item.index}
                data-rain="none"
                ref={virtualizer.measureElement}
                className={cn(
                  // Hold a readable line length for prose and code, centered.
                  'absolute inset-x-0 top-0',
                  THREAD_COLUMN,
                  next && 'border-b',
                  next && !grouped && 'border-border/60 dark:border-white/15',
                  // The border keeps its height while a short centered line
                  // takes its place between rows of one sender.
                  grouped &&
                    'border-transparent after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-px after:mx-auto after:w-16 after:border-b after:border-border/60 dark:after:border-white/15'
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
                    pending={pendingStates.get(entry.message.id)}
                    collapsed={collapsedIDs.has(entry.message.id)}
                    onUndo={
                      entry.message.id === undoMessageID
                        ? () => onUndoMessage(entry.message)
                        : undefined
                    }
                    undoPending={undoPending}
                    modelName={modelName}
                    directory={directory}
                    star={star}
                    speech={speech}
                    revealToolID={
                      toolCallTarget?.messageID === entry.message.id
                        ? toolCallTarget.toolID
                        : undefined
                    }
                    actions={
                      canActOnMessage(entry.message)
                        ? {
                            onFork: () => onForkMessage(entry.message),
                            onForward: () => onForwardMessage(entry.message),
                            onEdit: () => onEditMessage(entry.message),
                            onForwardSelection: (text) => onForwardMessage(entry.message, text),
                            onAddSelection,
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
                            // A running thread never blocks the rail. Forking
                            // and forwarding leave the source untouched, and
                            // editing already interrupts the run when needed.
                            disabled: actionsDisabled,
                          }
                        : undefined
                    }
                    onToggle={() => onToggleMessage(entry.message.id)}
                  />
                ) : entry.type === 'hidden-activity' ? (
                  <HiddenActivityRow usageSummary={entry.usageSummary} />
                ) : (
                  <SystemEventRow event={entry.event} star={star} />
                )}
              </div>
            )
          })}
        </div>
        {/* Keep the trailing space outside the scroller's padding: a sticky
            action strip must be able to reach the real bottom edge. */}
        <div aria-hidden="true" data-rain="none" className={cn('h-4', findOpen && 'md:h-24')} />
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
              <ArrowUpIcon className="size-3.5 max-md:size-5" />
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
              <ArrowDownIcon className="size-3.5 max-md:size-5" />
              <span className="sr-only">Scroll to next message; double-tap for the bottom</span>
            </Button>
            <Separator orientation="vertical" className="mx-1 h-4 max-md:h-5" />
          </div>,
          navSlot.node
        )}
    </div>
  )
}
