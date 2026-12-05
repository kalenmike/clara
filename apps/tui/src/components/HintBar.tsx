import { Box, Text } from 'ink'

/** The one hint that stays above the composer. */
export function HintBar({ width }: { width: number }) {
  return (
    <Box width={width} justifyContent="flex-end">
      <Text dimColor>Alt+H help</Text>
    </Box>
  )
}
