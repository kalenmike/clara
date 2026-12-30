import { describe, expect, it } from 'vitest'
import { UI_KIT_ENTRIES } from './discover'

describe('UI kit discovery', () => {
  it('discovers a flat, unique list of entries sorted by id', () => {
    expect(UI_KIT_ENTRIES.length).toBeGreaterThan(0)
    const ids = UI_KIT_ENTRIES.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual([...ids].sort((left, right) => left.localeCompare(right)))
  })

  it('covers modules from components, patterns, and blocks', () => {
    const paths = UI_KIT_ENTRIES.map((entry) => entry.path)
    expect(paths.some((path) => path.includes('/packages/ui/src/components/'))).toBe(true)
    expect(paths.some((path) => path.includes('/packages/ui/src/patterns/'))).toBe(true)
    expect(paths.some((path) => path.includes('/packages/ui/src/blocks/'))).toBe(true)

    const ids = UI_KIT_ENTRIES.map((entry) => entry.id)
    expect(ids).toContain('button')
    expect(ids).toContain('copy-button')
    expect(ids).toContain('host-resources')
    expect(ids).toContain('thread-sidebar-row')
    expect(ids.some((id) => id.endsWith('.demo'))).toBe(false)
  })

  it('pairs every discovered module with a demo', () => {
    const missing = UI_KIT_ENTRIES.filter((entry) => !entry.Demo).map((entry) => entry.id)
    expect(missing).toEqual([])
  })

  it('lists sorted exports excluding default', () => {
    for (const entry of UI_KIT_ENTRIES) {
      expect(entry.exports).not.toContain('default')
      expect(entry.exports).toEqual([...entry.exports].sort())
    }
  })
})
