import { Box, Text } from 'ink'
import stringWidth from 'string-width'
import { truncate } from '../transcript/wrap.ts'
import { COLORS } from '../theme.ts'

const PROMPT = '› '
const PROMPT_WIDTH = 2
const CURSOR = '▌'
const MAX_LINES = 6
const DEFAULT_PLACEHOLDER = 'Write a message… · / commands · @ mentions'

export type ComposerProps = {
  value: string
  cursor: number
  width: number
  busy: boolean
  placeholder?: string
  onSubmit?: never
  paletteOpen: boolean
}

type Segment = { text: string; cursor: boolean }

type DisplayLine = {
  segments: Segment[]
  cursor: boolean
}

/**
 * The rule above the input: the logo's far-edge blue while the agent works,
 * brand violet while the palette is open, and faint at rest.
 */
export function composerRuleColor(busy: boolean, paletteOpen: boolean): string {
  if (busy) return COLORS.brandTo
  return paletteOpen ? COLORS.brand : COLORS.faint
}

/**
 * Presentational composer. The caller owns the text, cursor, and key handling;
 * this only wraps the text, places the block cursor, and windows long input.
 */
export function Composer({ value, cursor, width, busy, placeholder, paletteOpen }: ComposerProps) {
  const columns = Math.max(1, width)
  const contentWidth = Math.max(1, columns - PROMPT_WIDTH)
  const { lines, cursorLine } = buildLines(value, cursor, contentWidth)
  const start = Math.max(
    0,
    Math.min(lines.length - MAX_LINES, cursorLine - Math.floor(MAX_LINES / 2))
  )
  const visible = lines.slice(start, start + MAX_LINES)
  const ruleColor = composerRuleColor(busy, paletteOpen)
  const shownPlaceholder =
    value.length === 0
      ? truncate(placeholder ?? DEFAULT_PLACEHOLDER, Math.max(0, contentWidth - 1))
      : undefined

  return (
    <Box flexDirection="column">
      <Text color={ruleColor}>{'─'.repeat(columns)}</Text>
      {visible.map((line, offset) => {
        const absolute = start + offset
        return (
          <Box key={absolute}>
            <Text color={COLORS.brand}>{absolute === 0 ? PROMPT : '  '}</Text>
            {line.segments.length === 0 && !line.cursor ? (
              <Text> </Text>
            ) : (
              <Text>
                {line.segments.map((segment, index) =>
                  segment.cursor ? (
                    <Text key={index} inverse color={COLORS.brand}>
                      {segment.text}
                    </Text>
                  ) : (
                    <Text key={index}>{segment.text}</Text>
                  )
                )}
                {shownPlaceholder && line.cursor ? <Text dimColor>{shownPlaceholder}</Text> : null}
              </Text>
            )}
          </Box>
        )
      })}
    </Box>
  )
}

function buildLines(
  value: string,
  cursor: number,
  columns: number
): { lines: DisplayLine[]; cursorLine: number } {
  const position = clampCursor(cursor, value.length)
  const limit = Math.max(1, columns)
  const lines: DisplayLine[] = [emptyLine()]
  let lineWidth = 0
  let cursorLine = 0
  let inserted = false

  const current = () => lines[lines.length - 1]!
  const push = (text: string, isCursor: boolean) => {
    const line = current()
    const last = line.segments[line.segments.length - 1]
    if (!isCursor && last && !last.cursor) last.text += text
    else line.segments.push({ text, cursor: isCursor })
  }
  const wrap = () => {
    lines.push(emptyLine())
    lineWidth = 0
  }
  const fit = (width: number) => {
    if (lineWidth > 0 && lineWidth + width > limit) wrap()
  }
  const placeCursor = () => {
    fit(1)
    push(CURSOR, true)
    current().cursor = true
    cursorLine = lines.length - 1
    lineWidth += 1
    inserted = true
  }

  for (let index = 0; index <= value.length; index += 1) {
    if (index === position && !inserted) placeCursor()
    if (index === value.length) break

    const char = value[index]!
    if (char === '\n') {
      wrap()
      continue
    }

    const width = Math.max(0, stringWidth(char))
    fit(width)
    push(char, false)
    lineWidth += width
  }

  if (!inserted) placeCursor()
  return { lines, cursorLine }
}

function emptyLine(): DisplayLine {
  return { segments: [], cursor: false }
}

function clampCursor(cursor: number, length: number): number {
  if (!Number.isFinite(cursor)) return 0
  return Math.max(0, Math.min(length, Math.trunc(cursor)))
}
