import { Box, Text } from 'ink'
import { slotColor } from '../theme.ts'
import type { SpaceSlot } from '../types.ts'

const SLOT_COUNT = 5

/**
 * The five Space slots. A filled slot shows its number; an empty slot stays a
 * blank bracket. Attention, running, and idle colors come from `slotColor`, so
 * a TUI slot matches the same badge on the web client.
 */
export function SpaceBar({ slots }: { slots: readonly SpaceSlot[] }) {
  const ordered = Array.from({ length: SLOT_COUNT }, (_, index) =>
    slots.find((slot) => slot.index === index)
  )

  return (
    <Box>
      {ordered.map((slot, index) => {
        const active = slot?.active ?? false
        const filled = slot?.space !== undefined
        return (
          <Box key={index} marginRight={index === SLOT_COUNT - 1 ? 0 : 1}>
            <Text
              bold={active}
              inverse={active}
              color={slotColor(slot?.kind ?? null, slot?.running ?? 0, active)}
            >
              {filled ? `[${index + 1}]` : '[ ]'}
            </Text>
          </Box>
        )
      })}
    </Box>
  )
}
