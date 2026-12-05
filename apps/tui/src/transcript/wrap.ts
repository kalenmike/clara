import stringWidth from 'string-width'
import type { TranscriptLine } from '../types.ts'

/** Visual width of plain text. Ink renders these strings directly, so there is no ANSI to strip. */
export function displayWidth(text: string): number {
  return stringWidth(text)
}

/**
 * Cut text down to `width` columns, ending with an ellipsis when anything was
 * removed. Wide characters are never split in half; a character wider than the
 * whole budget is the only case that can exceed it.
 */
export function truncate(text: string, width: number): string {
  if (width <= 0) return ''
  if (displayWidth(text) <= width) return text

  const ellipsis = '…'
  const budget = width - displayWidth(ellipsis)
  if (budget <= 0) return ellipsis

  let out = ''
  let used = 0
  for (const char of text) {
    const charWidth = displayWidth(char)
    if (used + charWidth > budget) break
    out += char
    used += charWidth
  }
  return `${out}${ellipsis}`
}

/**
 * Wrap one logical line to `width` columns. Words are kept together where they
 * fit and hard-broken when a single word is wider than the line. An existing
 * newline starts a new logical line rather than being treated as whitespace.
 */
export function wrapLine(text: string, width: number): string[] {
  if (width <= 0) return [text]
  return text.split('\n').flatMap((line) => wrapOne(line, width))
}

/** Wrap a list of logical lines, preserving their order. */
export function wrapLines(lines: readonly string[], width: number): string[] {
  return lines.flatMap((line) => wrapLine(line, width))
}

/** One column of horizontal inset on each side of a filled user block. */
export const USER_BLOCK_INSET = 1

/** The horizontal inset a filled block gets at `columns`; zero when too narrow. */
export function userBlockInset(columns: number): number {
  return columns > USER_BLOCK_INSET * 2 ? USER_BLOCK_INSET : 0
}

/**
 * Wrap formatted transcript rows while keeping their tone and block styling.
 * Filled user blocks reserve their horizontal padding while wrapping so the
 * line count still matches the painted rows. The App uses this to know the
 * real scroll range; the component uses the same result for painting.
 */
export function wrapTranscriptLines(
  lines: readonly TranscriptLine[],
  width: number
): TranscriptLine[] {
  const columns = Math.max(1, Math.trunc(width))
  const wrapped: TranscriptLine[] = []
  for (const line of lines) {
    const inset = line.block ? userBlockInset(columns) : 0
    const content = Math.max(1, columns - inset * 2)
    for (const segment of wrapLine(line.text, content)) {
      wrapped.push({ ...line, text: segment })
    }
  }
  return wrapped
}

function wrapOne(line: string, width: number): string[] {
  if (line === '') return ['']
  if (displayWidth(line) <= width) return [line]

  const out: string[] = []
  let current = ''

  const flush = () => {
    const trimmed = current.trimEnd()
    if (trimmed !== '' || out.length === 0) out.push(trimmed)
    current = ''
  }

  const tokens = line.match(/\s+|\S+/g) ?? []
  for (const token of tokens) {
    if (/^\s+$/.test(token)) {
      if (current === '') continue
      if (displayWidth(current + token) <= width) current += token
      else flush()
      continue
    }

    if (displayWidth(current + token) <= width) {
      current += token
      continue
    }

    if (current !== '') flush()

    let word = token
    while (displayWidth(word) > width) {
      const [head, tail] = splitAtWidth(word, width)
      if (head === '') break
      out.push(head)
      word = tail
    }
    current = word
  }

  flush()
  return out.length > 0 ? out : ['']
}

/** Split `text` into the longest possible head that fits `width`, and the rest. */
function splitAtWidth(text: string, width: number): [string, string] {
  const chars = [...text]
  let head = ''
  let used = 0

  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index]!
    const charWidth = displayWidth(char)
    if (used + charWidth > width) {
      if (head === '') return [char, chars.slice(index + 1).join('')]
      return [head, chars.slice(index).join('')]
    }
    head += char
    used += charWidth
  }

  return [head, '']
}
