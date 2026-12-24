/** One group of whole lines, 1-based and inclusive. */
export type LineRange = { start: number; end: number }

/** Sort groups and join the ones that overlap or touch. */
export function mergeLineRanges(ranges: readonly LineRange[]): LineRange[] {
  const merged: LineRange[] = []
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1]
    if (last && range.start <= last.end + 1) last.end = Math.max(last.end, range.end)
    else merged.push({ ...range })
  }
  return merged
}

export function sameLineRanges(a: readonly LineRange[], b: readonly LineRange[]): boolean {
  return (
    a.length === b.length &&
    a.every((range, index) => range.start === b[index]?.start && range.end === b[index]?.end)
  )
}

/** The selection as people read it: `Line 4` or `Lines 12–18, 30`. */
export function describeLineRanges(ranges: readonly LineRange[]): string {
  const single = ranges.length === 1 && ranges[0]!.start === ranges[0]!.end
  const parts = ranges.map(({ start, end }) => (start === end ? `${start}` : `${start}–${end}`))
  return `${single ? 'Line' : 'Lines'} ${parts.join(', ')}`
}

function rangeReference(path: string, { start, end }: LineRange): string {
  return start === end ? `${path}:${start}` : `${path}:${start}-${end}`
}

/** One `path:start-end` line per group. */
export function fileReferenceText(path: string, ranges: readonly LineRange[]): string {
  return ranges.map((range) => rangeReference(path, range)).join('\n')
}

/** Each group's reference followed by its complete lines in a code fence. */
export function fileQuoteText(path: string, content: string, ranges: readonly LineRange[]): string {
  // The same breaks CodeMirror splits on, so the numbers match the gutter.
  const lines = content.split(/\r\n?|\n/)
  const language = /[^/\\]\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? ''
  return ranges
    .map((range) => {
      const text = lines.slice(range.start - 1, range.end).join('\n')
      const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
      const fence = '`'.repeat(Math.max(3, longest + 1))
      return `${rangeReference(path, range)}\n${fence}${language}\n${text}\n${fence}`
    })
    .join('\n\n')
}

/**
 * The path to name in a message. A linked worktree holds another copy of the
 * same files, so its paths are absolute; otherwise they stay relative to the
 * thread's directory.
 */
export function messageFilePath(
  path: string,
  filesDirectory: string | undefined,
  threadDirectory: string | undefined
): string {
  if (!filesDirectory || filesDirectory === threadDirectory) return path
  if (/^(?:[\\/]|[a-z]:[\\/])/i.test(path)) return path
  return `${filesDirectory.replace(/[\\/]+$/, '')}/${path}`
}

/** Formats with a rendered form, where the viewer offers Preview and Source. */
export function filePreviewKind(path: string): 'markdown' | 'svg' | undefined {
  if (/\.(?:md|markdown)$/i.test(path)) return 'markdown'
  if (/\.svg$/i.test(path)) return 'svg'
  return undefined
}
