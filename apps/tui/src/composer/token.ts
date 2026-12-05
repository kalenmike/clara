/**
 * Composer token detection.
 *
 * A command token starts with `/` at column 0 and never spans whitespace, so it
 * can only be the first word. A mention starts with `@` at the start of the
 * input or right after whitespace. In both cases the cursor must be inside the
 * token (including immediately after its last character).
 */
export type Token = {
  kind: 'command' | 'mention'
  /** Inclusive start index of the marker. */
  start: number
  /** Exclusive end index of the token. */
  end: number
  /** The text typed after the marker, up to the cursor. */
  query: string
}

export type TokenReplacement = {
  text: string
  /** Cursor position after the replacement. */
  cursor: number
}

const WHITESPACE = /\s/

export function findToken(text: string, cursor: number): Token | null {
  const position = clampCursor(cursor, text.length)
  const command = commandToken(text, position)
  if (command) return command
  return mentionToken(text, position)
}

/**
 * Replace the token span with `value`, adding a single trailing space. The
 * result carries the cursor position so the caller can keep the editor state.
 */
export function replaceToken(text: string, token: Token, value: string): TokenReplacement {
  const nextChar = text[token.end]
  const needsSpace = !/\s$/.test(value) && (nextChar === undefined || !/\s/.test(nextChar))
  const inserted = needsSpace ? `${value} ` : value
  const next = text.slice(0, token.start) + inserted + text.slice(token.end)
  return { text: next, cursor: token.start + inserted.length }
}

function commandToken(text: string, cursor: number): Token | null {
  if (text[0] !== '/') return null
  const end = wordEnd(text, 0)
  if (cursor < 1 || cursor > end) return null
  return { kind: 'command', start: 0, end, query: text.slice(1, cursor) }
}

function mentionToken(text: string, cursor: number): Token | null {
  const start = wordStart(text, cursor)
  if (text[start] !== '@') return null
  if (cursor <= start) return null
  const end = wordEnd(text, start)
  if (cursor > end) return null
  return { kind: 'mention', start, end, query: text.slice(start + 1, cursor) }
}

function wordStart(text: string, cursor: number): number {
  let index = cursor
  while (index > 0 && !WHITESPACE.test(text[index - 1]!)) index -= 1
  return index
}

function wordEnd(text: string, start: number): number {
  let index = start
  while (index < text.length && !WHITESPACE.test(text[index]!)) index += 1
  return index
}

function clampCursor(cursor: number, length: number): number {
  if (!Number.isFinite(cursor)) return 0
  return Math.max(0, Math.min(length, Math.trunc(cursor)))
}
