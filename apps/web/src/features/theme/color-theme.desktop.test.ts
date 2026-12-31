import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseActiveTheme, serializeActiveTheme, type StoredTheme } from '@clara/theme'
import catppuccinRaw from '../../../../registry/themes/clara/catppuccin.json?raw'

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))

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
  __TAURI__: {
    core: {
      invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>
    }
  }
}

let root: FakeRoot
let store: Map<string, string>
let files: Map<string, string>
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

function safeThemeName(value: string): string {
  const stem = value
    .trim()
    .toLowerCase()
    .replace(/\.json$/i, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${stem || 'theme'}.json`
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
  files = new Map()
  const invoke = async (command: string, args?: Record<string, unknown>) => {
    if (command === 'theme_file_list') {
      return [...files.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([fileName, content]) => ({ fileName, content }))
    }
    if (command === 'theme_file_write') {
      const fileName = safeThemeName(String(args?.fileName ?? 'theme'))
      files.set(fileName, String(args?.content ?? ''))
      return fileName
    }
    if (command === 'theme_file_delete') {
      files.delete(String(args?.fileName ?? ''))
      return undefined
    }
    throw new Error(`Unexpected command ${command}`)
  }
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
    __TAURI__: { core: { invoke } },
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

describe('desktop color theme store', () => {
  it('scans the config folder, skips invalid files, and reapplies the stored selection', async () => {
    files.set('blueprint.json', JSON.stringify({ ...THEME_FILE, name: 'Blueprint' }))
    files.set('broken.json', '{')
    const first = await loadThemeModule()
    const id = first.installedThemeId('blueprint.json')
    store.set('clara.colorTheme', id)
    store.set('clara.theme', 'dark')

    await first.refreshInstalledThemes()

    const options = first.readColorThemes()
    expect(options.map((option) => option.value)).toEqual(['default', id])
    expect(options.find((option) => option.value === id)).toMatchObject({
      label: 'Blueprint',
      custom: true,
      shared: false,
    })
    expect(first.readColorTheme()).toBe(id)
    expect(root.dataset.theme).toBe(id)
    expect(root.dataset.radius).toBe('soft')
    expect(first.readInstalledThemeErrors()).toHaveLength(1)
    expect(first.readInstalledThemeErrors()[0]).toContain('broken.json')

    const active = parseActiveTheme(JSON.parse(first.readActiveThemeSyncValue()!))
    expect(active.ok && active.value).toEqual({
      id,
      name: 'Blueprint',
      radius: 'soft',
      light: THEME_FILE.light,
      dark: THEME_FILE.dark,
    })
  })

  it('imports into the theme folder, selects the full document, and survives reload', async () => {
    const theme = await loadThemeModule()
    const result = await theme.importCustomTheme(THEME_FILE, { fileName: 'Aurora' })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(files.has('aurora.json')).toBe(true)
    const saved = JSON.parse(files.get('aurora.json')!)
    expect(saved).toMatchObject({
      schemaVersion: 1,
      name: 'Aurora',
      radius: 'soft',
      dark: { 'markdown-heading': '#ff0000' },
    })
    expect(theme.readColorThemes().map((option) => option.value)).toContain(result.theme.id)

    theme.saveColorTheme(result.theme.id)
    const active = parseActiveTheme(JSON.parse(theme.readActiveThemeSyncValue()!))
    expect(active.ok && active.value).toEqual(result.theme)

    vi.resetModules()
    const reloaded = await loadThemeModule()
    expect(reloaded.readColorTheme()).toBe(result.theme.id)
    expect(reloaded.readColorThemes().map((option) => option.value)).toContain(result.theme.id)
    await reloaded.refreshInstalledThemes()
    expect(reloaded.readColorTheme()).toBe(result.theme.id)
  })

  it('deletes the theme file and falls back to Clara when it was active', async () => {
    const theme = await loadThemeModule()
    const result = await theme.importCustomTheme(THEME_FILE, { fileName: 'Aurora' })
    if (!result.ok) throw new Error('theme import failed')
    theme.saveColorTheme(result.theme.id)

    expect(await theme.removeCustomTheme(result.theme.id)).toBe(true)
    expect(files.has('aurora.json')).toBe(false)
    expect(theme.readColorTheme()).toBe('default')
    const active = parseActiveTheme(JSON.parse(theme.readActiveThemeSyncValue()!))
    expect(active.ok && active.value.id).toBe('default')
    expect(theme.readColorThemes().map((option) => option.value)).not.toContain(result.theme.id)
  })

  it('migrates legacy browser custom themes into the config folder once', async () => {
    store.set('clara.customThemes', JSON.stringify({ version: 1, themes: [STORED_THEME] }))
    store.set('clara.colorTheme', STORED_THEME.id)
    const theme = await loadThemeModule()

    await theme.refreshInstalledThemes()

    expect(files.has('custom-deadbeef.json')).toBe(true)
    expect(store.has('clara.customThemes')).toBe(false)
    expect(theme.readColorThemes().map((option) => option.value)).toContain(STORED_THEME.id)
    expect(theme.readColorTheme()).toBe(STORED_THEME.id)
    const active = parseActiveTheme(JSON.parse(theme.readActiveThemeSyncValue()!))
    expect(active.ok && active.value.id).toBe(STORED_THEME.id)
  })

  it('shows a synced active theme that is not installed locally as shared', async () => {
    const theme = await loadThemeModule()
    await theme.refreshInstalledThemes()
    theme.applyActiveThemeSyncValue(serializeActiveTheme(STORED_THEME))

    expect(theme.readColorThemes().map((option) => option.value)).toEqual([
      'default',
      STORED_THEME.id,
    ])
    expect(theme.readColorThemes()[1]).toMatchObject({ shared: true, custom: false })
    expect(theme.readColorTheme()).toBe(STORED_THEME.id)

    theme.saveColorTheme('default')
    expect(theme.readColorThemes().map((option) => option.value)).toEqual(['default'])
  })

  it('repairs an old Catppuccin file on import', async () => {
    const file = JSON.parse(catppuccinRaw) as {
      schemaVersion: number
      name: string
      light: Record<string, string>
      dark: Record<string, string>
    }
    const old = {
      ...file,
      dark: { ...file.dark, border: '#313244' },
    }
    const theme = await loadThemeModule()
    const result = await theme.importCustomTheme(old, { fileName: 'Catppuccin' })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.theme.dark.border).toBe('#45475a')
  })
})
