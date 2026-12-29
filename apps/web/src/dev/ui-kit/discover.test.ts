import { describe, expect, it } from 'vitest'
import { UI_KIT_GROUPS } from './discover'

describe('UI kit discovery', () => {
  it('discovers primitives and patterns from packages/ui', () => {
    const ids = UI_KIT_GROUPS.map((group) => group.id)
    expect(ids).toEqual(['primitives', 'patterns'])

    for (const group of UI_KIT_GROUPS) {
      expect(group.entries.length).toBeGreaterThan(0)
      expect(new Set(group.entries.map((entry) => entry.id)).size).toBe(group.entries.length)
    }
  })

  it('pairs every discovered module with a demo', () => {
    const missing = UI_KIT_GROUPS.flatMap((group) =>
      group.entries.filter((entry) => !entry.Demo).map((entry) => entry.id)
    )
    expect(missing).toEqual([])
  })
})
