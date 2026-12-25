import { beforeEach, describe, expect, it, vi } from 'vitest'

const storage = new Map<string, string>()

async function load(stored: unknown) {
  storage.set('clara.sync', JSON.stringify(stored))
  vi.resetModules()
  return (await import('./preferences')).readSyncPreferences()
}

beforeEach(() => {
  storage.clear()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  })
})

describe('sync preferences migration', () => {
  it('carries Project over to Spaces and forces a full pull', async () => {
    const next = await load({ categories: { project: true, theme: true }, revision: 7, dirty: [] })

    expect(next.categories.spaces).toBe(true)
    expect(next.categories.theme).toBe(true)
    expect(next.categories).not.toHaveProperty('project')
    expect(next.revision).toBeNull()
  })

  it('keeps Spaces off, and the revision, when Project was off', async () => {
    const next = await load({ categories: { project: false }, revision: 7, dirty: [] })

    expect(next.categories.spaces).toBe(false)
    expect(next.revision).toBe(7)
  })

  it('prefers a stored Spaces choice', async () => {
    const next = await load({
      categories: { project: true, spaces: false },
      revision: 7,
      dirty: [],
    })

    expect(next.categories.spaces).toBe(false)
    expect(next.revision).toBe(7)
  })
})
