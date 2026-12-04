import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type FakeWindow = {
  localStorage: {
    getItem: (key: string) => string | null
    setItem: (key: string, value: string) => void
    removeItem: (key: string) => void
  }
  addEventListener: (type: string, listener: (event: { key: string | null }) => void) => void
}

let store: Map<string, string>
let fakeWindow: FakeWindow
let storageListener: ((event: { key: string | null }) => void) | null

beforeEach(() => {
  vi.resetModules()
  store = new Map()
  storageListener = null
  fakeWindow = {
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value)
      },
      removeItem: (key) => {
        store.delete(key)
      },
    },
    addEventListener: (type, listener) => {
      if (type === 'storage') storageListener = listener
    },
  }
  Object.assign(globalThis, { window: fakeWindow })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window')
})

async function loadProfile() {
  return import('./user-profile')
}

describe('user profile store', () => {
  it('defaults to the theme color and first avatar', async () => {
    const profile = await loadProfile()

    expect(profile.readUserProfile()).toEqual({ color: null, avatar: 'astronaut' })
    expect(profile.readUserProfileValue()).toBeNull()
  })

  it('keeps a stable snapshot between reads', async () => {
    const profile = await loadProfile()
    const first = profile.readUserProfile()

    expect(profile.readUserProfile()).toBe(first)
  })

  it('saves a color and avatar as one versioned value', async () => {
    const profile = await loadProfile()

    const saved = profile.saveUserProfile({ color: '#7C3AED', avatar: 'fox' })
    expect(saved).toEqual({ color: '#7c3aed', avatar: 'fox' })
    expect(JSON.parse(store.get('clara.userProfile') as string)).toEqual({
      version: 1,
      color: '#7c3aed',
      avatar: 'fox',
    })

    expect(JSON.parse(profile.readUserProfileValue() as string)).toEqual({
      version: 1,
      color: '#7c3aed',
      avatar: 'fox',
    })
  })

  it('keeps an unpicked field null so later defaults still reach it', async () => {
    const profile = await loadProfile()

    profile.saveUserProfile({ color: '#2563eb' })
    expect(profile.readUserProfile()).toEqual({ color: '#2563eb', avatar: 'astronaut' })

    expect(JSON.parse(profile.readUserProfileValue() as string)).toEqual({
      version: 1,
      color: '#2563eb',
      avatar: null,
    })
  })

  it('applies a valid synced value and rejects malformed ones', async () => {
    const profile = await loadProfile()

    expect(
      profile.applyUserProfileValue(JSON.stringify({ version: 1, color: '#0891B2', avatar: 'owl' }))
    ).toBe(true)
    expect(profile.readUserProfile()).toEqual({ color: '#0891b2', avatar: 'owl' })

    expect(profile.applyUserProfileValue('{')).toBe(false)
    expect(profile.applyUserProfileValue(JSON.stringify({ color: '#000000' }))).toBe(false)
    expect(profile.applyUserProfileValue(JSON.stringify({ version: 2 }))).toBe(false)
    expect(
      profile.applyUserProfileValue(
        JSON.stringify({ version: 1, color: 'red', avatar: 'astronaut' })
      )
    ).toBe(false)
    expect(
      profile.applyUserProfileValue(
        JSON.stringify({ version: 1, color: '#000000', avatar: 'dragon' })
      )
    ).toBe(false)

    expect(profile.readUserProfile()).toEqual({ color: '#0891b2', avatar: 'owl' })
  })

  it('refreshes when another tab writes the profile', async () => {
    const profile = await loadProfile()
    let changes = 0
    const unsubscribe = profile.subscribeUserProfile(() => {
      changes += 1
    })

    store.set('clara.userProfile', JSON.stringify({ version: 1, color: '#e11d48', avatar: 'cat' }))
    storageListener?.({ key: 'clara.userProfile' })

    expect(changes).toBe(1)
    expect(profile.readUserProfile()).toEqual({ color: '#e11d48', avatar: 'cat' })

    unsubscribe()
  })
})
