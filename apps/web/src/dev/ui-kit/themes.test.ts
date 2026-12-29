import { describe, expect, it } from 'vitest'
import { KIT_THEMES } from './themes'

const registryThemeFiles = Object.keys(import.meta.glob('../../../../registry/themes/clara/*.json'))

describe('UI kit themes', () => {
  it('loads the bundled Clara palette plus every registry theme', () => {
    const registryIds = registryThemeFiles
      .map((path) => (path.split('/').pop() ?? path).replace(/\.json$/, ''))
      .sort()
    expect(KIT_THEMES[0]?.id).toBe('default')
    expect(
      KIT_THEMES.slice(1)
        .map((theme) => theme.id)
        .sort()
    ).toEqual(registryIds)
  })

  it('has unique ids and names and non-empty variants', () => {
    expect(new Set(KIT_THEMES.map((theme) => theme.id)).size).toBe(KIT_THEMES.length)
    expect(new Set(KIT_THEMES.map((theme) => theme.name)).size).toBe(KIT_THEMES.length)
    for (const theme of KIT_THEMES) {
      expect(Object.keys(theme.light).length).toBeGreaterThan(0)
      expect(Object.keys(theme.dark).length).toBeGreaterThan(0)
    }
  })
})
