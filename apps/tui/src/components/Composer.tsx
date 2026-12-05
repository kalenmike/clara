import { Box, Text } from 'ink'
import { COLORS } from '../theme.ts'

export function Composer({ value, busy }: { value: string; busy: boolean }) {
  return (
    <Box flexDirection="column">
      <Text color={busy ? COLORS.warning : COLORS.faint}>
        {'─'.repeat(Math.max(10, (process.stdout.columns ?? 80) - 1))}
      </Text>
      <Box>
        <Text color={COLORS.brand}>› </Text>
        <Text>{value || 'Write a message…'}</Text>
        <Text color={COLORS.brand}>▌</Text>
      </Box>
    </Box>
  )
}
