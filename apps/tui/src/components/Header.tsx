import { Box, Text } from 'ink'
import { COLORS } from '../theme.ts'
import { headerVersion } from '../version.ts'
import type { ConnectionView } from '../types.ts'

export function Header({
  version,
  width,
  connection,
}: {
  version: string
  width: number
  connection: ConnectionView
}) {
  if (width < 40) {
    return (
      <Box>
        <Text bold color={COLORS.brand}>
          Clara
        </Text>
        <Text dimColor> {headerVersion(version, width)}</Text>
        <Text dimColor> · {connection.stream}</Text>
      </Box>
    )
  }

  return (
    <Box flexDirection="column">
      <Box>
        <Text bold color={COLORS.brand}>
          Clara
        </Text>
        <Text dimColor> {headerVersion(version, width)}</Text>
        <Text dimColor> · {connection.stream}</Text>
      </Box>
    </Box>
  )
}
