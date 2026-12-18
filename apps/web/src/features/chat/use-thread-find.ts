import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { ClaraModelRef, ClaraThreadMessage } from '@clara/api-contract'
import { chatStore, type ClaraClient } from '@clara/sdk'
import { buildTimeline } from '@/features/chat/timeline'
import { cycleMatchIndex, type ThreadFindDirection } from '@/features/chat/thread-find-shortcut'
import type { ThreadFindBarStatus } from '@/components/chat/thread-find-bar'
import {
  buildMatchRangeMap,
  buildTranscriptSegments,
  findTranscriptMatches,
  type TranscriptMatch,
  type TranscriptMatchRange,
  type TranscriptSegment,
} from '@/features/chat/transcript-search'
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
 */
export function useThreadFind({
  threadID,
  client,
  liveMessages,
  verbosity,
  streaming,
  modelName,
  visibleRowKey,
}: {
  threadID: string
  client: ClaraClient | null | undefined
  liveMessages: ClaraThreadMessage[]
  verbosity: Verbosity
  streaming: boolean
  modelName?: (model: ClaraModelRef) => string
  visibleRowKey: string | null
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
  const wantSearch = open && query.length > 0

  useEffect(() => {
    setOpen(false)
    setQuery('')
    setFocusRequest(0)
    setCurrentMatchID(null)
    setBackfill('idle')
    setBuffer(null)
    setRetryKey(0)
    setRestartKey(0)
    bufferRef.current = null
    currentIndexRef.current = -1
    lastQueryRef.current = ''
  }, [threadID])

  useEffect(() => {
    if (!wantSearch || !client) {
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
  }, [client, restartKey, retryKey, threadID, wantSearch])

  const searchMessages = useMemo(
    () =>
      !wantSearch
        ? []
        : buffer
          ? combineLiveAndBufferedMessages(liveMessages, buffer)
          : liveMessages,
    [buffer, liveMessages, wantSearch]
  )

  const searchTimeline = useMemo(
    () => (wantSearch ? buildTimeline(searchMessages, { verbosity, streaming }) : []),
    [searchMessages, streaming, verbosity, wantSearch]
  )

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
      lastQueryRef.current = query
      const start = matchStartIndex(matches, visibleRowIndex)
      currentIndexRef.current = start
      setCurrentMatchID(matches[start]?.id ?? null)
      return
    }

    const existing = currentMatchID ? matches.findIndex((match) => match.id === currentMatchID) : -1
    if (existing >= 0) {
      currentIndexRef.current = existing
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

  const openFind = useCallback(() => {
    setOpen(true)
    setFocusRequest((value) => value + 1)
  }, [])

  const closeFind = useCallback(() => {
    setOpen(false)
  }, [])

  const step = useCallback(
    (direction: ThreadFindDirection) => {
      if (matches.length === 0) return
      const current = currentMatchID
        ? matches.findIndex((match) => match.id === currentMatchID)
        : -1
      const next = cycleMatchIndex(current, matches.length, direction)
      const match = matches[next]
      if (!match) return
      currentIndexRef.current = next
      setCurrentMatchID(match.id)
    },
    [currentMatchID, matches]
  )

  const next = useCallback(() => step('next'), [step])
  const previous = useCallback(() => step('previous'), [step])

  const status: ThreadFindBarStatus = !wantSearch
    ? 'idle'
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
    reveal,
    openFind,
    closeFind,
    next,
    previous,
    retry: () => setRetryKey((value) => value + 1),
  }
}
