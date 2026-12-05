import { Box, Text } from 'ink'
import { truncate } from '../transcript/wrap.ts'
import { COLORS } from '../theme.ts'

export type SessionDetailsProps = {
  harness?: string
  model?: string
  agent?: string
  provider?: string
  width: number
}

/**
 * The line under the composer: harness · model · agent · provider. It mirrors
 * the session's current target so the next prompt never starts somewhere
 * unexpected.
 */
export function SessionDetails({ harness, model, agent, provider, width }: SessionDetailsProps) {
  const parts = [harness, model, agent, provider]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value))
  const line = parts.length > 0 ? parts.join(' · ') : 'No harness'

  return (
    <Box flexDirection="column">
      <Text color={COLORS.faint}>{'─'.repeat(Math.max(1, width))}</Text>
      <Text dimColor>{truncate(line, width)}</Text>
    </Box>
  )
}
