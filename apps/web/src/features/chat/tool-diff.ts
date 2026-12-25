import { parsePatch, structuredPatch, type StructuredPatch, type StructuredPatchHunk } from 'diff'

/** Past this many edits the line diff is abandoned for a plain replacement. */
const MAX_EDIT_LENGTH = 2_000

type ToolDiffLineKind = 'context' | 'added' | 'removed' | 'gap'

export type ToolDiffLine = {
  kind: ToolDiffLineKind
  text: string
  /** Offset in `ToolDiff.text`. Gap lines are not part of that text. */
  start: number
  /** The line's number in the file, when the harness reported it. */
  number?: number
  /** Hidden lines this gap can reveal. `count` is unknown past a cut file. */
  gap?: { id: number; count?: number }
  /** A line taken from the file, not from the patch. */
  revealed?: boolean
}

export type ToolDiff = {
  lines: ToolDiffLine[]
  /** Every line without its sign, joined by newlines. Find offsets refer to it. */
  text: string
  additions: number
  deletions: number
}

type RawLine = Omit<ToolDiffLine, 'start'>

/** Diffs the harness computed, which carry real line numbers. */
export function diffFromPatches(patches: readonly string[]): ToolDiff | undefined {
  const lines: RawLine[] = []
  try {
    for (const patch of patches) {
      const files = parsePatch(patch).filter((file) => file.hunks.length > 0)
      for (const file of files) {
        const several = patches.length > 1 || files.length > 1
        if (several) lines.push({ kind: 'gap', text: file.newFileName ?? file.oldFileName ?? '' })
        appendHunks(lines, file, true)
      }
    }
  } catch {
    return undefined
  }
  return lines.length > 0 ? finish(lines) : undefined
}

/** Diffs of replaced snippets. Their place in the file is unknown. */
export function diffFromEdits(edits: readonly { before: string; after: string }[]): ToolDiff {
  const lines: RawLine[] = []
  for (const { before, after } of edits) {
    if (lines.length > 0) lines.push({ kind: 'gap', text: '' })
    const patch = structuredPatch(
      '',
      '',
      terminated(before),
      terminated(after),
      undefined,
      undefined,
      { context: 3, maxEditLength: MAX_EDIT_LENGTH }
    )
    if (patch) {
      appendHunks(lines, patch, false)
      continue
    }
    for (const text of splitLines(before)) lines.push({ kind: 'removed', text })
    for (const text of splitLines(after)) lines.push({ kind: 'added', text })
  }
  return finish(lines)
}

/** A written file. The harness does not report what it replaced. */
export function diffFromContent(content: string): ToolDiff {
  return finish(
    splitLines(content).map((text, index) => ({ kind: 'added', text, number: index + 1 }))
  )
}

function appendHunks(lines: RawLine[], patch: StructuredPatch, numbered: boolean): void {
  patch.hunks.forEach((hunk, index) => {
    if (index > 0) lines.push({ kind: 'gap', text: '' })
    appendHunk(lines, hunk, numbered)
  })
}

function appendHunk(lines: RawLine[], hunk: StructuredPatchHunk, numbered: boolean): void {
  let before = hunk.oldStart
  let after = hunk.newStart
  for (const line of hunk.lines) {
    const sign = line[0]
    const text = line.slice(1).replace(/\r$/, '')
    if (sign === '+') {
      lines.push({ kind: 'added', text, ...(numbered ? { number: after } : {}) })
      after += 1
    } else if (sign === '-') {
      lines.push({ kind: 'removed', text, ...(numbered ? { number: before } : {}) })
      before += 1
    } else if (sign !== '\\') {
      lines.push({ kind: 'context', text, ...(numbered ? { number: after } : {}) })
      before += 1
      after += 1
    }
  }
}

/** The file as it is now. A cut file is missing its end. */
type CurrentFile = { content: string; truncated: boolean }

/**
 * One file's patch with the unchanged lines between hunks as gaps, or as lines
 * where `expanded` names the gap. `stale` means the file does not match the
 * patch, so no gap can be opened.
 */
export function diffWithGaps(
  patch: string,
  file: CurrentFile | undefined,
  expanded: ReadonlySet<number> | 'all'
): { diff: ToolDiff; stale: boolean } | undefined {
  let hunks: StructuredPatchHunk[]
  try {
    hunks = parsePatch(patch)[0]?.hunks ?? []
  } catch {
    return undefined
  }
  if (hunks.length === 0) return undefined

  const current = file && currentLines(file)
  const truncated = file?.truncated ?? false
  const stale =
    current !== undefined && !hunks.every((hunk) => hunkMatches(hunk, current, truncated))
  const lines: RawLine[] = []

  /** Lines `from` to `to` of the file; without `to`, up to its end. */
  const gap = (id: number, from: number, to?: number) => {
    if (to !== undefined && to < from) return
    if (!current || stale) {
      if (id > 0 && to !== undefined) lines.push({ kind: 'gap', text: '' })
      return
    }
    const last = Math.min(to ?? current.length, current.length)
    const cut = to === undefined ? truncated : last < to
    if (last < from) {
      if (cut) lines.push({ kind: 'gap', text: '' })
      return
    }
    if (expanded !== 'all' && !expanded.has(id)) {
      lines.push({ kind: 'gap', text: '', gap: { id, ...(cut ? {} : { count: last - from + 1 }) } })
      return
    }
    for (let number = from; number <= last; number += 1) {
      lines.push({ kind: 'context', text: current[number - 1] ?? '', number, revealed: true })
    }
    if (cut) lines.push({ kind: 'gap', text: '' })
  }

  let next = 1
  hunks.forEach((hunk, index) => {
    // The parser already moves a hunk without new lines past the line it names.
    gap(index, next, hunk.newStart - 1)
    appendHunk(lines, hunk, true)
    next = hunk.newStart + hunk.newLines
  })
  gap(hunks.length, next)
  return { diff: finish(lines), stale }
}

function currentLines({ content, truncated }: CurrentFile): string[] {
  const lines = content.split('\n')
  // What follows the last newline is nothing, or a line that may be cut.
  if (truncated || lines.at(-1) === '') lines.pop()
  return lines.map((line) => line.replace(/\r$/, ''))
}

/** Whether the hunk's new side is in the file, as far as the file was read. */
function hunkMatches(
  hunk: StructuredPatchHunk,
  current: readonly string[],
  truncated: boolean
): boolean {
  let number = hunk.newStart
  for (const line of hunk.lines) {
    if (line[0] !== '+' && line[0] !== ' ') continue
    const text = current[number - 1]
    if (text === undefined) return truncated
    if (text !== line.slice(1).replace(/\r$/, '')) return false
    number += 1
  }
  return true
}

function finish(raw: RawLine[]): ToolDiff {
  let offset = 0
  let additions = 0
  let deletions = 0
  const text: string[] = []
  const lines = raw.map((line) => {
    const start = offset
    if (line.kind !== 'gap') {
      text.push(line.text)
      offset += line.text.length + 1
    }
    if (line.kind === 'added') additions += 1
    if (line.kind === 'removed') deletions += 1
    return { ...line, start }
  })
  return { lines, text: text.join('\n'), additions, deletions }
}

/** Snippets rarely end in a newline, and a missing one is not a change. */
function terminated(text: string): string {
  return text === '' || text.endsWith('\n') ? text : `${text}\n`
}

function splitLines(text: string): string[] {
  if (text === '') return []
  return text.replace(/\r?\n$/, '').split(/\r?\n/)
}
