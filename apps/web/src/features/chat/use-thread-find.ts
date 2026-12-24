import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { ClaraModelRef, ClaraThreadMessage } from '@clara/api-contract'
import { chatStore, type ClaraClient } from '@clara/sdk'
import { buildTimeline } from '@/features/chat/timeline'
import { cycleMatchIndex, type FindDirection } from '@/features/find/find-shortcut'
import type { ThreadFindBarStatus } from '@/components/chat/thread-find-bar'
import {
  buildMatchRangeMap,
  buildTranscriptSegments,
  findTranscriptMatches,
  type TranscriptMatch,
  type TranscriptMatchRange,
  type TranscriptSegment,
} from '@/features/chat/transcript-search'
import {
  filterStarred,
  missingStars,
  oldestBufferedStar,
  STARRED_VERBOSITY,
} from '@/features/chat/starred-timeline'
import { fetchOlderHistoryPage } from '@/features/chat/thread-history'
import {
  combineLiveAndBufferedMessages,
  drainThreadHistory,
  emptyHistoryBuffer,
  isTargetLive,
  planHistoryPromotion,
  type HistoryBuffer,
} from '@/features/chat/thread-history-backfill'
import type { Verbosity } from '@/features/chat/verbosity'

export type ThreadFindReveal = {
  messageID: string
  matchID: string
  segmentID: string
  reveal?: TranscriptSegment['reveal']
}

const NO_MATCH_RANGES: ReadonlyMap<string, readonly TranscriptMatchRange[]> = new Map()

type FindBackfill = 'idle' | 'searching' | 'complete' | 'failed'

function matchStartIndex(matches: readonly TranscriptMatch[], visibleRowIndex: number): number {
  if (matches.length === 0) return -1
  if (visibleRowIndex < 0) return 0
  const following = matches.findIndex((match) => match.rowIndex >= visibleRowIndex)
  return following === -1 ? 0 : following
}

/**
 * Owns the local find session for one open thread. Search runs over the live
 * transcript plus a find-owned history buffer; older pages are fetched without
 * touching the live transcript until a result outside the loaded window is
 * selected.
 *
 * The starred view narrows both the transcript and the search to starred rows.
 * It needs every starred message loaded, so it walks history without a query.
 */
export function useThreadFind({
  threadID,
  client,
  liveMessages,
  verbosity: savedVerbosity,
  streaming,
  modelName,
  visibleRowKey,
  starredIDs,
}: {
  threadID: string
  client: ClaraClient | null | undefined
  liveMessages: ClaraThreadMessage[]
  verbosity: Verbosity
  streaming: boolean
  modelName?: (model: ClaraModelRef) => string
  visibleRowKey: string | null
  starredIDs: ReadonlySet<string>
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [focusRequest, setFocusRequest] = useState(0)
  const [currentMatchID, setCurrentMatchID] = useState<string | null>(null)
  const [backfill, setBackfill] = useState<FindBackfill>('idle')
  const [buffer, setBuffer] = useState<HistoryBuffer | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const [restartKey, setRestartKey] = useState(0)
  const bufferRef = useRef<HistoryBuffer | null>(null)
  const currentIndexRef = useRef(-1)
  const lastQueryRef = useRef('')
  /** Leaving the starred view must not jump to a match the reader never chose. */
  const holdPositionRef = useRef(false)
  const [starredOnly, setStarredOnly] = useState(false)
  const starred = open && starredOnly && starredIDs.size > 0
  const verbosity = starred ? STARRED_VERBOSITY : savedVerbosity
  const wantSearch = open && query.length > 0
  const missing = useMemo(
    () => (starred ? missingStars(liveMessages, starredIDs) : null),
    [liveMessages, starred, starredIDs]
  )
  const wantHistory = missing ? missing.size > 0 : wantSearch

  // Removing the last star ends the view, and a later star must not reopen it.
  useEffect(() => {
    if (starredIDs.size > 0 || !starredOnly) return
    holdPositionRef.current = true
    setStarredOnly(false)
  }, [starredIDs, starredOnly])

  useEffect(() => {
    setOpen(false)
    setQuery('')
    setFocusRequest(0)
    setCurrentMatchID(null)
    setBackfill('idle')
    setBuffer(null)
    setRetryKey(0)
    setRestartKey(0)
    setStarredOnly(false)
    holdPositionRef.current = false
    bufferRef.current = null
    currentIndexRef.current = -1
    lastQueryRef.current = ''
  }, [threadID])

  useEffect(() => {
    if (!wantHistory || !client) {
      bufferRef.current = null
      setBuffer(null)
      setBackfill('idle')
      return
    }

    const older = chatStore.getOlderPage(threadID)
    if (!older.cursor) {
      bufferRef.current = null
      setBuffer(null)
      setBackfill('complete')
      return
    }

    const controller = new AbortController()
    const start = { cursor: older.cursor, generation: older.generation }
    const initial = emptyHistoryBuffer(start)
    bufferRef.current = initial
    setBuffer(initial)
    setBackfill('searching')

    void drainThreadHistory({
      start,
      fetchPage: (cursor, signal) => fetchOlderHistoryPage(client, threadID, cursor, signal),
      getGeneration: () => chatStore.getOlderPage(threadID).generation,
      signal: controller.signal,
      isCancelled: () => controller.signal.aborted,
      onPage: (_page, next) => {
        if (controller.signal.aborted) return
        bufferRef.current = next
        setBuffer(next)
      },
    }).then((result) => {
      if (controller.signal.aborted) return
      bufferRef.current = result.buffer
      setBuffer(result.buffer)
      if (result.status === 'exhausted') setBackfill('complete')
      else if (result.status === 'failed') setBackfill('failed')
      else if (result.status === 'stale') {
        setBackfill('searching')
        setRestartKey((value) => value + 1)
      } else setBackfill('idle')
    })

    return () => controller.abort()
  }, [client, restartKey, retryKey, threadID, wantHistory])

  const searchMessages = useMemo(
    () =>
      !wantSearch
        ? []
        : buffer
          ? combineLiveAndBufferedMessages(liveMessages, buffer)
          : liveMessages,
    [buffer, liveMessages, wantSearch]
  )

  const searchTimeline = useMemo(() => {
    if (!wantSearch) return []
    const items = buildTimeline(searchMessages, { verbosity, streaming })
    return starred ? filterStarred(items, starredIDs) : items
  }, [searchMessages, starred, starredIDs, streaming, verbosity, wantSearch])

  const segments = useMemo(
    () => (wantSearch ? buildTranscriptSegments(searchTimeline, { verbosity, modelName }) : []),
    [modelName, searchTimeline, verbosity, wantSearch]
  )

  const matches = useMemo(
    () => (wantSearch ? findTranscriptMatches(segments, query) : []),
    [query, segments, wantSearch]
  )

  const visibleRowIndex = useMemo(() => {
    if (!visibleRowKey) return -1
    return searchTimeline.findIndex((item) => item.key === visibleRowKey)
  }, [searchTimeline, visibleRowKey])

  useEffect(() => {
    if (!query || matches.length === 0) {
      lastQueryRef.current = query
      currentIndexRef.current = -1
      setCurrentMatchID(null)
      return
    }

    if (lastQueryRef.current !== query) {
      holdPositionRef.current = false
      lastQueryRef.current = query
      const start = matchStartIndex(matches, visibleRowIndex)
      currentIndexRef.current = start
      setCurrentMatchID(matches[start]?.id ?? null)
      return
    }

    const existing = currentMatchID ? matches.findIndex((match) => match.id === currentMatchID) : -1
    if (existing >= 0) {
      currentIndexRef.current = existing
      holdPositionRef.current = false
      return
    }
    if (holdPositionRef.current) {
      currentIndexRef.current = -1
      setCurrentMatchID(null)
      return
    }

    const start =
      currentIndexRef.current < 0
        ? matchStartIndex(matches, visibleRowIndex)
        : Math.min(currentIndexRef.current, matches.length - 1)
    currentIndexRef.current = start
    setCurrentMatchID(matches[start]?.id ?? null)
  }, [currentMatchID, matches, query, visibleRowIndex])

  const activeMatch = useMemo(
    () => (currentMatchID ? (matches.find((match) => match.id === currentMatchID) ?? null) : null),
    [currentMatchID, matches]
  )
  const currentIndex = activeMatch ? matches.findIndex((match) => match.id === activeMatch.id) : -1
  const rangesBySegment = useMemo(
    () => buildMatchRangeMap(matches, activeMatch?.id),
    [activeMatch?.id, matches]
  )

  // A match outside the loaded window becomes reachable by moving the pages up
  // to it into the live store. The buffer stays the source of truth until then.
  useEffect(() => {
    if (!open || !activeMatch?.messageID || !bufferRef.current) return
    if (isTargetLive(liveMessages, activeMatch.messageID)) return
    const older = chatStore.getOlderPage(threadID)
    if (!older.cursor || older.generation !== bufferRef.current.origin.generation) return
    const plan = planHistoryPromotion({
      buffer: bufferRef.current,
      liveCursor: older.cursor,
      targetID: activeMatch.messageID,
      liveMessages,
    })
    if (!plan) return
    chatStore.prependOlder(threadID, plan.messages, plan.nextCursor, older.generation)
  }, [activeMatch?.id, activeMatch?.messageID, liveMessages, open, threadID])

  useEffect(() => {
    if (!buffer || !missing || missing.size === 0) return
    const targetID = oldestBufferedStar(buffer, missing)
    if (!targetID) return
    const older = chatStore.getOlderPage(threadID)
    if (!older.cursor || older.generation !== buffer.origin.generation) return
    const plan = planHistoryPromotion({
      buffer,
      liveCursor: older.cursor,
      targetID,
      liveMessages,
    })
    if (!plan) return
    chatStore.prependOlder(threadID, plan.messages, plan.nextCursor, older.generation)
  }, [buffer, liveMessages, missing, threadID])

  const openFind = useCallback(() => {
    setOpen(true)
    setFocusRequest((value) => value + 1)
  }, [])

  const closeFind = useCallback(() => {
    setOpen(false)
    setStarredOnly(false)
  }, [])

  /** Leave the starred view for a scroll target other than the current match. */
  const showAll = useCallback(() => {
    if (!starred) return
    holdPositionRef.current = true
    setCurrentMatchID(null)
    setStarredOnly(false)
  }, [starred])

  const toggleStarredOnly = useCallback(() => {
    holdPositionRef.current = starred
    setStarredOnly(!starred)
  }, [starred])

  const step = useCallback(
    (direction: FindDirection) => {
      if (matches.length === 0) return
      const current = currentMatchID
        ? matches.findIndex((match) => match.id === currentMatchID)
        : -1
      const next = cycleMatchIndex(current, matches.length, direction)
      const match = matches[next]
      if (!match) return
      currentIndexRef.current = next
      holdPositionRef.current = false
      setCurrentMatchID(match.id)
    },
    [currentMatchID, matches]
  )

  const next = useCallback(() => step('next'), [step])
  const previous = useCallback(() => step('previous'), [step])

  const status: ThreadFindBarStatus =
    !wantSearch && !starred
      ? 'idle'
      : !wantHistory
        ? 'complete'
        : backfill === 'failed'
          ? 'failed'
          : backfill === 'complete'
            ? 'complete'
            : 'searching'

  const reveal = useMemo<ThreadFindReveal | null>(
    () =>
      open && activeMatch?.messageID
        ? {
            messageID: activeMatch.messageID,
            matchID: activeMatch.id,
            segmentID: activeMatch.segmentID,
            reveal: activeMatch.reveal,
          }
        : null,
    [activeMatch, open]
  )

  return {
    open,
    query,
    setQuery,
    status,
    matches,
    rangesBySegment: open ? rangesBySegment : NO_MATCH_RANGES,
    currentIndex,
    activeMatchID: open ? (activeMatch?.id ?? null) : null,
    focusRequest,
    starredOnly: starred,
    toggleStarredOnly,
    showAll,
    reveal,
    openFind,
    closeFind,
    next,
    previous,
    retry: () => setRetryKey((value) => value + 1),
  }
}
