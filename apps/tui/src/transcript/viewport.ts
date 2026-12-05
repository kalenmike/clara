/** The visible slice of a line list, plus the largest offset the list supports. */
export type WindowRange = {
  /** First visible index (inclusive). */
  start: number
  /** Last visible index (exclusive). */
  end: number
  /** Largest scroll offset for the current list and window size. */
  maxOffset: number
}

/**
 * Resolve a visible range for a list. Offset 0 is the newest tail; a positive
 * offset moves the window up through older lines. Out-of-range offsets clamp
 * instead of dropping content, so callers can keep a large offset while new
 * lines arrive.
 */
export function windowRange(total: number, maxLines: number, scrollOffset: number): WindowRange {
  const count = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0
  const size = Number.isFinite(maxLines) ? Math.max(0, Math.trunc(maxLines)) : 0

  if (size === 0 || count === 0) {
    return { start: 0, end: 0, maxOffset: 0 }
  }

  const maxOffset = Math.max(0, count - size)
  const offset = clampOffset(scrollOffset, maxOffset)
  const end = count - offset
  const start = Math.max(0, end - size)
  return { start, end, maxOffset }
}

/** Window a list of plain lines. */
export function windowLines(
  lines: readonly string[],
  maxLines: number,
  scrollOffset: number
): { lines: string[]; maxOffset: number } {
  const range = windowRange(lines.length, maxLines, scrollOffset)
  return { lines: lines.slice(range.start, range.end), maxOffset: range.maxOffset }
}

function clampOffset(value: number, maxOffset: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(maxOffset, Math.max(0, Math.trunc(value)))
}
