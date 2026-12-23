import { parsePatch, structuredPatch, type StructuredPatch } from 'diff'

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
  })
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
