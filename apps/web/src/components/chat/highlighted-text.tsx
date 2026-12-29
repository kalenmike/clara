import { Fragment, type ReactNode } from 'react'
import { Mark } from '@clara/ui/components/typography'

import type { CodeToken } from '@/components/code/code-highlight'

export type HighlightRange = {
  id: string
  start: number
  end: number
  current?: boolean
}

type ResolvedRange = HighlightRange & { start: number; end: number }

function resolveRanges(ranges: readonly HighlightRange[], textLength: number): ResolvedRange[] {
  const sorted = ranges
    .map((range) => ({
      ...range,
      start: Math.trunc(range.start),
      end: Math.trunc(range.end),
    }))
    .filter(
      (range) =>
        Number.isFinite(range.start) &&
        Number.isFinite(range.end) &&
        range.start < textLength &&
        range.end > 0
    )
    .map((range) => ({
      ...range,
      start: Math.max(0, range.start),
      end: Math.min(textLength, range.end),
    }))
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)

  const resolved: ResolvedRange[] = []
  let cursor = 0
  for (const range of sorted) {
    const start = Math.max(range.start, cursor)
    if (start >= range.end) continue
    resolved.push({ ...range, start })
    cursor = range.end
  }
  return resolved
}

/** One stretch of text with its syntax tokens, which are sorted and disjoint. */
function renderSlice(
  text: string,
  from: number,
  to: number,
  tokens: readonly CodeToken[] | undefined
): ReactNode {
  if (!tokens?.length) return text.slice(from, to)
  const content: ReactNode[] = []
  let cursor = from
  for (const token of tokens) {
    if (token.end <= cursor) continue
    if (token.start >= to) break
    const start = Math.max(token.start, cursor)
    const end = Math.min(token.end, to)
    if (start > cursor) content.push(text.slice(cursor, start))
    content.push(
      <span key={start} className={token.className}>
        {text.slice(start, end)}
      </span>
    )
    cursor = end
  }
  if (cursor < to) content.push(text.slice(cursor, to))
  return content
}

/**
 * Render plain text with matched ranges marked in place. No DOM mutation and
 * no wrapper when there is nothing to highlight; text is escaped by React.
 */
export function HighlightedText({
  text,
  ranges,
  segmentID,
  tokens,
}: {
  text: string
  ranges: readonly HighlightRange[]
  /** Syntax tokens to color, under any matches. */
  tokens?: readonly CodeToken[]
  /** Optional projected-block or tool segment id for `data-find-segment`. */
  segmentID?: string
}): ReactNode {
  const resolved = resolveRanges(ranges, text.length)
  if (resolved.length === 0) return <>{renderSlice(text, 0, text.length, tokens)}</>

  const content: ReactNode[] = []
  let cursor = 0
  for (const range of resolved) {
    if (range.start > cursor) {
      content.push(
        <Fragment key={cursor}>{renderSlice(text, cursor, range.start, tokens)}</Fragment>
      )
    }
    content.push(
      <Mark
        key={`${range.id}:${range.start}-${range.end}`}
        data-find-match={range.id}
        data-find-segment={segmentID}
        data-find-current={range.current ? 'true' : 'false'}
      >
        {renderSlice(text, range.start, range.end, tokens)}
      </Mark>
    )
    cursor = range.end
  }
  if (cursor < text.length) {
    content.push(<Fragment key={cursor}>{renderSlice(text, cursor, text.length, tokens)}</Fragment>)
  }

  return <>{content}</>
}
