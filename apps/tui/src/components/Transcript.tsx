import { Box, Text } from 'ink'
import { COLORS } from '../theme.ts'
import type { TranscriptLine } from '../types.ts'

export function Transcript({ lines }: { lines: readonly TranscriptLine[] }) {
  if (lines.length === 0) {
    return (
      <Box>
        <Text dimColor>No messages yet. Send one below.</Text>
      </Box>
    )
  }

  return (
    <Box flexDirection="column">
      {lines.map((line, index) => (
        <Text
          key={`${index}-${line.text.slice(0, 12)}`}
          color={
            line.tone === 'error'
              ? COLORS.error
              : line.tone === 'success'
                ? COLORS.success
                : line.tone === 'user'
                  ? COLORS.userText
                  : line.tone === 'assistant'
                    ? COLORS.assistant
                    : COLORS.muted
          }
          backgroundColor={line.tone === 'user' ? COLORS.userBackground : undefined}
          bold={line.bold}
          dimColor={line.tone === 'dim' || line.tone === 'system'}
        >
          {line.text}
        </Text>
      ))}
    </Box>
  )
}
