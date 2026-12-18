/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useMemo, type ReactNode } from 'react'

import type { FindHighlightRange } from '@/features/chat/markdown-find'
import type { ThreadFindReveal } from '@/features/chat/use-thread-find'

export type FindHighlightValue = {
  ranges: ReadonlyMap<string, readonly FindHighlightRange[]>
  currentMatchID: string | null
  reveal: ThreadFindReveal | null
}

const EMPTY_RANGES: readonly FindHighlightRange[] = []
const FindHighlightContext = createContext<FindHighlightValue | null>(null)

export function FindHighlightProvider({
  ranges,
  currentMatchID,
  reveal,
  children,
}: FindHighlightValue & { children: ReactNode }) {
  const value = useMemo(
    () => ({ ranges, currentMatchID, reveal }),
    [currentMatchID, ranges, reveal]
  )
  return <FindHighlightContext.Provider value={value}>{children}</FindHighlightContext.Provider>
}

export function useFindHighlight(): FindHighlightValue | null {
  return useContext(FindHighlightContext)
}

export function useSegmentRanges(segmentID: string): readonly FindHighlightRange[] {
  const context = useContext(FindHighlightContext)
  if (!context) return EMPTY_RANGES
  return context.ranges.get(segmentID) ?? EMPTY_RANGES
}

export function useFindReveal(prefix: string): boolean {
  const context = useContext(FindHighlightContext)
  if (!context?.reveal) return false
  return context.reveal.segmentID.startsWith(prefix)
}
