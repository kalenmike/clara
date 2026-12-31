import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseActiveTheme, serializeActiveTheme, type StoredTheme } from '@clara/theme'

type FakeRoot = {
  properties: Map<string, string>
  dataset: Record<string, string>
  style: {
    setProperty: (name: string, value: string) => void
    removeProperty: (name: string) => void
  }
  classList: { contains: (name: string) => boolean }
}

type FakeWindow = {
  localStorage: {
    getItem: (key: string) => string | null
    setItem: (key: string, value: string) => void
    removeItem: (key: string) => void
  }
  addEventListener: () => void
  matchMedia: () => { matches: boolean; addEventListener: () => void }
}

let root: FakeRoot
let store: Map<string, string>
let fakeWindow: FakeWindow

const THEME_FILE = {
  schemaVersion: 1,
  name: 'Aurora',
  radius: 'soft',
  light: {
    background: '#ffffff',
    foreground: '#111111',
    primary: '#aa0000',
    'primary-foreground': '#ffffff',
    'markdown-heading': '#aa0000',
  },
  dark: {
    background: '#000000',
    foreground: '#eeeeee',
    primary: '#ff0000',
    'primary-foreground': '#000000',
    'markdown-heading': '#ff0000',
  },
}

const STORED_THEME: StoredTheme = {
  id: 'custom-deadbeef',
  name: THEME_FILE.name,
  radius: THEME_FILE.radius,
  light: THEME_FILE.light,
  dark: THEME_FILE.dark,
}

function createRoot(): FakeRoot {
  const properties = new Map<string, string>()
  const dataset: Record<string, string> = {}
  return {
    properties,
    dataset,
    style: {
      setProperty: (name, value) => properties.set(name, value),
      removeProperty: (name) => properties.delete(name),
    },
    classList: { contains: () => false },
  }
}

async function loadThemeModule() {
  return import('./color-theme')
}

beforeEach(() => {
  vi.resetModules()
  root = createRoot()
  store = new Map()
  fakeWindow = {
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => {
        store.delete(key)
      },
    },
    addEventListener: () => undefined,
    matchMedia: () => ({ matches: false, addEventListener: () => undefined }),
  }

  Object.assign(globalThis, {
    document: { documentElement: root },
    window: fakeWindow,
  })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'document')
  Reflect.deleteProperty(globalThis, 'window')
})

describe('browser color theme store', () => {
  it('lists only Clara and the active shared theme', async () => {
    const theme = await loadThemeModule()
    expect(theme.readColorThemes().map((option) => option.value)).toEqual(['default'])

    expect(theme.applyActiveThemeSyncValue(serializeActiveTheme(STORED_THEME))).toBe(true)

    const options = theme.readColorThemes()
    expect(options.map((option) => option.value)).toEqual(['default', STORED_THEME.id])
    const shared = options.find((option) => option.value === STORED_THEME.id)
    expect(shared?.shared).toBe(true)
    expect(shared?.custom).toBe(false)
  })

  it('applies the full active theme document, including radius and markdown tokens', async () => {
    store.set('clara.theme', 'dark')
    const theme = await loadThemeModule()
    const applied = theme.applyActiveThemeSyncValue(serializeActiveTheme(STORED_THEME))

    expect(applied).toBe(true)
    expect(theme.readColorTheme()).toBe(STORED_THEME.id)
    expect(store.get('clara.colorTheme')).toBe(STORED_THEME.id)
    expect(root.dataset.theme).toBe(STORED_THEME.id)
    expect(root.dataset.radius).toBe('soft')
    expect(root.properties.get('--background')).toBe('#000000')
    expect(root.properties.get('--markdown-heading')).toBe('#ff0000')

    const parsed = parseActiveTheme(JSON.parse(theme.readActiveThemeSyncValue()!))
    expect(parsed.ok && parsed.value).toEqual(STORED_THEME)
  })

  it('falls back to Clara and keeps the synced selection when the theme is invalid or missing', async () => {
    const theme = await loadThemeModule()
    store.set('clara.colorTheme', 'custom-deadbeef')

    expect(theme.readActiveThemeSyncValue()).toBeNull()
    expect(theme.readColorTheme()).toBe('default')
    expect(theme.applyActiveThemeSyncValue('not-json')).toBe(false)
    expect(theme.applyActiveThemeSyncValue('{"version":1,"themes":[]}')).toBe(false)
    expect(store.has('clara.activeTheme')).toBe(false)
  })

  it('selecting Clara updates the shared active document', async () => {
    const theme = await loadThemeModule()
    theme.applyActiveThemeSyncValue(serializeActiveTheme(STORED_THEME))
    theme.saveColorTheme('default')

    expect(theme.readColorTheme()).toBe('default')
    const parsed = parseActiveTheme(JSON.parse(theme.readActiveThemeSyncValue()!))
    expect(parsed.ok && parsed.value.id).toBe('default')
  })

  it('rejects saving themes on browser/PWA clients', async () => {
    const theme = await loadThemeModule()
    const result = await theme.importCustomTheme(THEME_FILE)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors[0]?.path).toBe('theme')
    expect(store.has('clara.customThemes')).toBe(false)
    expect(store.has('clara.installedThemes')).toBe(false)
    expect(await theme.removeCustomTheme(STORED_THEME.id)).toBe(false)
  })

  it('ignores legacy local custom theme catalogs', async () => {
    store.set('clara.customThemes', JSON.stringify({ version: 1, themes: [STORED_THEME] }))
    const theme = await loadThemeModule()

    expect(theme.readColorThemes().map((option) => option.value)).toEqual(['default'])
  })
})
