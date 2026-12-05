import type { Key } from 'ink'
import type { SpaceSlot } from '../types.ts'

/**
 * Read one Alt-modified character. Legacy terminals send `ESC` followed by the
 * character, while the Kitty keyboard protocol reports the character directly
 * with the modifier flags. Ctrl and Meta are never combined here.
 */
export function altCharacter(input: string, key: Key): string | undefined {
  if (!key.meta || key.ctrl) return undefined
  const text = input.startsWith('\u001b') ? input.slice(1) : input
  return [...text].length === 1 ? text.toLowerCase() : undefined
}

/** Map Alt+1 through Alt+5 to a zero-based Space slot. */
export function altSlotIndex(input: string, key: Key): number | undefined {
  const character = altCharacter(input, key)
  if (!character || !/^[1-5]$/.test(character)) return undefined
  return Number(character) - 1
}

/**
 * Cycle through the filled Space slots in header order. With no active slot the
 * first press picks the first slot going forward and the last going backward.
 */
export function cycleSlotIndex(slots: readonly SpaceSlot[], direction: 1 | -1): number | undefined {
  const filled = slots
    .filter((slot) => slot.space !== undefined)
    .map((slot) => slot.index)
    .sort((left, right) => left - right)
  if (filled.length === 0) return undefined

  const active = slots.find((slot) => slot.active)?.index
  const current = active === undefined ? -1 : filled.indexOf(active)
  if (current === -1) return direction > 0 ? filled[0] : filled.at(-1)
  return filled[(current + direction + filled.length) % filled.length]
}
