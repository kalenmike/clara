import { Box, Text } from 'ink'
import { COLORS } from '../theme.ts'
import { windowRange } from '../transcript/viewport.ts'
import { userBlockInset, wrapTranscriptLines } from '../transcript/wrap.ts'
import type { TranscriptLine, TranscriptTone } from '../types.ts'

export type TranscriptProps = {
  lines: readonly TranscriptLine[]
  width?: number
  maxLines?: number
  /** 0 shows the newest tail; positive values scroll up through older lines. */
  scrollOffset?: number
  /** The caller already ran `wrapTranscriptLines` and wants no second pass. */
  preWrapped?: boolean
}

/**
 * Render the transcript viewport. The formatter already picked tones; this
 * component wraps to the terminal width, windows the result, and paints it.
 * Scrolling is owned by the App so keyboard handling stays in one place.
 */
export function Transcript({
  lines,
  width = process.stdout.columns ?? 80,
  maxLines = process.stdout.rows ?? 24,
  scrollOffset = 0,
  preWrapped = false,
}: TranscriptProps) {
  if (lines.length === 0) {
    return (
      <Box>
        <Text dimColor>No messages yet. Send one below.</Text>
      </Box>
    )
  }

  const columns = Math.max(1, Math.trunc(width))
  const wrapped = preWrapped ? lines : wrapTranscriptLines(lines, columns)

  const range = windowRange(wrapped.length, maxLines, scrollOffset)
  const visible = wrapped.slice(range.start, range.end)

  return (
    <Box flexDirection="column">
      {visible.map((line, index) => (
        <TranscriptRow
          key={`${range.start + index}-${line.text.slice(0, 16)}`}
          line={line}
          width={columns}
        />
      ))}
    </Box>
  )
}

function TranscriptRow({ line, width }: { line: TranscriptLine; width: number }) {
  const text = line.text === '' ? ' ' : line.text

  if (line.block) {
    return (
      <Box width={width} paddingX={userBlockInset(width)} backgroundColor={COLORS.userBackground}>
        <Text color={COLORS.userText} bold={line.bold}>
          {text}
        </Text>
      </Box>
    )
  }

  return (
    <Text
      color={toneColor(line.tone)}
      bold={line.bold}
      dimColor={line.tone === 'dim' || line.tone === 'system'}
    >
      {text}
    </Text>
  )
}

function toneColor(tone: TranscriptTone): string {
  switch (tone) {
    case 'user':
      return COLORS.userText
    case 'assistant':
      return COLORS.assistant
    case 'error':
      return COLORS.error
    case 'success':
      return COLORS.success
    case 'question':
      return COLORS.question
    case 'dim':
    case 'system':
      return COLORS.muted
  }
}
