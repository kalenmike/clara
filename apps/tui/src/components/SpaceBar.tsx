import { Box, Text } from 'ink'
import { slotColor } from '../theme.ts'
import type { SpaceSlot } from '../types.ts'

export function SpaceBar({ slots }: { slots: readonly SpaceSlot[] }) {
  return (
    <Box>
      {slots.slice(0, 5).map((slot) => (
        <Box key={slot.index} marginRight={1}>
          <Text
            bold={slot.active}
            inverse={slot.active}
            color={slotColor(slot.kind, slot.running, slot.active)}
          >
            {slot.space ? `[${slot.index + 1}]` : '[ ]'}
          </Text>
        </Box>
      ))}
    </Box>
  )
}
