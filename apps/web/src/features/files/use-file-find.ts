import { useCallback, useEffect, useMemo, useState } from 'react'

import { cycleMatchIndex, type FindDirection } from '@/features/find/find-shortcut'
import { findLiteralMatches, type LiteralMatch } from '@/features/find/literal-search'

export type FileFindQuery = {
  matches: readonly LiteralMatch[]
  currentIndex: number
}

/** Status copy for the file find bar; empty hides the status line. */
export function fileFindStatusText(
  query: string,
  matchCount: number,
  currentIndex: number
): string {
  if (query.length === 0) return ''
  if (matchCount === 0) return 'No matches'
  if (currentIndex < 0) return `${matchCount} ${matchCount === 1 ? 'match' : 'matches'}`
  return `${currentIndex + 1} of ${matchCount}`
}

/**
 * Local find session for one open file. Matches run over the loaded text only;
 * closing the bar clears highlights while the query survives until another
 * file opens.
 */
export function useFileFind({
  fileKey,
  content,
}: {
  fileKey: string
  content: string | undefined
}) {
  const [open, setOpen] = useState(false)
  const [query, setQueryState] = useState('')
  const [focusRequest, setFocusRequest] = useState(0)
  const [index, setIndex] = useState(0)

  useEffect(() => {
    setOpen(false)
    setQueryState('')
    setFocusRequest(0)
    setIndex(0)
  }, [fileKey])

  const matches = useMemo(
    () => (content === undefined || query.length === 0 ? [] : findLiteralMatches(content, query)),
    [content, query]
  )
  const currentIndex = matches.length === 0 ? -1 : Math.min(index, matches.length - 1)
  const activeMatch = currentIndex >= 0 ? (matches[currentIndex] ?? null) : null

  const setQuery = useCallback((next: string) => {
    setQueryState(next)
    setIndex(0)
  }, [])

  const openFind = useCallback(() => {
    setOpen(true)
    setFocusRequest((value) => value + 1)
  }, [])

  const closeFind = useCallback(() => {
    setOpen(false)
  }, [])

  const step = useCallback(
    (direction: FindDirection) => {
      if (matches.length === 0) return
      setIndex((value) => {
        const current = Math.min(value, matches.length - 1)
        return cycleMatchIndex(current, matches.length, direction)
      })
    },
    [matches.length]
  )

  const next = useCallback(() => step('next'), [step])
  const previous = useCallback(() => step('previous'), [step])

  return {
    open,
    query,
    setQuery,
    matches,
    currentIndex,
    activeMatch,
    focusRequest,
    openFind,
    closeFind,
    next,
    previous,
  }
}
