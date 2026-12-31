import { parse } from 'yaml'

export type Frontmatter = {
  /** Top-level YAML keys; empty when the block is empty. */
  data: Record<string, unknown>
  /** The Markdown after the closing delimiter, with its original line endings. */
  body: string
}

const OPEN = /^---[ \t]*$/
const CLOSE = /^(?:---|\.\.\.)[ \t]*$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The line's content without its terminator, and the offset after that terminator. */
function readLine(text: string, start: number): { content: string; next: number } | undefined {
  if (start >= text.length) return undefined
  const newline = text.indexOf('\n', start)
  if (newline === -1) return { content: text.slice(start), next: text.length }
  return { content: text.slice(start, newline).replace(/\r$/, ''), next: newline + 1 }
}

/**
 * Split YAML front matter off a Markdown file for the preview. Returns
 * undefined when there is no complete mapping at the very top, so callers can
 * render the original content unchanged.
 */
export function splitFrontmatter(source: string): Frontmatter | undefined {
  const text = source.startsWith('\uFEFF') ? source.slice(1) : source
  const first = readLine(text, 0)
  if (!first || !OPEN.test(first.content)) return undefined

  const yamlStart = first.next
  let lineStart = yamlStart
  for (;;) {
    const line = readLine(text, lineStart)
    if (!line) return undefined
    if (CLOSE.test(line.content)) {
      const yaml = text.slice(yamlStart, lineStart)
      let parsed: unknown
      try {
        parsed = parse(yaml)
      } catch {
        return undefined
      }
      if (parsed == null) return { data: {}, body: text.slice(line.next) }
      if (!isRecord(parsed)) return undefined
      return { data: parsed, body: text.slice(line.next) }
    }
    lineStart = line.next
  }
}
