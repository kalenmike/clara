import type { ReactNode } from 'react'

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

/**
 * Render plain text with matched ranges marked in place. No DOM mutation and
 * no wrapper when there is nothing to highlight; text is escaped by React.
 */
export function HighlightedText({
  text,
  ranges,
  segmentID,
}: {
  text: string
  ranges: readonly HighlightRange[]
  /** Optional projected-block or tool segment id for `data-find-segment`. */
  segmentID?: string
}): ReactNode {
  const resolved = resolveRanges(ranges, text.length)
  if (resolved.length === 0) return text

  const content: ReactNode[] = []
  let cursor = 0
  for (const range of resolved) {
    if (range.start > cursor) content.push(text.slice(cursor, range.start))
    content.push(
      <mark
        key={`${range.id}:${range.start}-${range.end}`}
        data-find-match={range.id}
        data-find-segment={segmentID}
        data-find-current={range.current ? 'true' : 'false'}
      >
        {text.slice(range.start, range.end)}
      </mark>
    )
    cursor = range.end
  }
  if (cursor < text.length) content.push(text.slice(cursor))

  return <>{content}</>
}
