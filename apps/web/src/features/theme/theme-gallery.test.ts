import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThemeCatalog, ClaraThemeCatalogEntry } from '@clara/api-contract'
import type { ThemeCatalogSource } from './theme-gallery'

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

let root: FakeRoot
let store: Map<string, string>
let files: Map<string, string>

const THEME_FILE = {
  schemaVersion: 1,
  name: 'Aurora',
  light: {
    background: '#ffffff',
    foreground: '#111111',
    primary: '#aa0000',
    'primary-foreground': '#ffffff',
  },
  dark: {
    background: '#000000',
    foreground: '#eeeeee',
    primary: '#ff0000',
    'primary-foreground': '#000000',
  },
}

const entry: ClaraThemeCatalogEntry = {
  registryId: 'official',
  provider: 'clara',
  product: 'aurora',
  version: '1.0.0',
  id: 'aurora',
  name: 'Aurora',
  file: '1.0.0/themes/aurora.json',
  sha256: 'a'.repeat(64),
  selected: true,
  priority: 100,
  trusted: true,
  signed: true,
  stale: false,
}

const catalog: ClaraThemeCatalog = {
  provider: 'clara',
  checkedAt: '2026-12-04T00:00:00.000Z',
  sources: [],
  themes: [entry],
}

function fakeClient(overrides: Partial<ThemeCatalogSource['theme']> = {}): ThemeCatalogSource {
  return {
    theme: {
      catalog: async () => catalog,
      file: async () => THEME_FILE,
      ...overrides,
    },
  }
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

async function loadGallery() {
  return import('./theme-gallery')
}

beforeEach(() => {
  vi.resetModules()
  root = createRoot()
  store = new Map()
  files = new Map()
  const invoke = async (command: string, args?: Record<string, unknown>) => {
    if (command === 'theme_file_list') {
      return [...files.entries()].map(([fileName, content]) => ({ fileName, content }))
    }
    if (command === 'theme_file_write') {
      const fileName = String(args?.fileName ?? 'theme')
        .toLowerCase()
        .replace(/\.json$/i, '')
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
      const saved = `${fileName || 'theme'}.json`
      files.set(saved, String(args?.content ?? ''))
      return saved
    }
    if (command === 'theme_file_delete') {
      files.delete(String(args?.fileName ?? ''))
      return undefined
    }
    throw new Error(`Unexpected command ${command}`)
  }
  Object.assign(globalThis, {
    document: { documentElement: root },
    window: {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => {
          store.delete(key)
        },
      },
      addEventListener: () => undefined,
      matchMedia: () => ({ matches: false, addEventListener: () => undefined }),
      __TAURI__: { core: { invoke } },
    },
  })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'document')
  Reflect.deleteProperty(globalThis, 'window')
})

describe('theme gallery', () => {
  it('reads the catalog from the hub', async () => {
    const gallery = await loadGallery()
    await expect(gallery.loadThemeCatalog(fakeClient())).resolves.toEqual(catalog)
  })

  it('validates a fetched theme file before import', async () => {
    const gallery = await loadGallery()
    await expect(gallery.loadThemeDocument(fakeClient(), entry)).resolves.toEqual({
      ok: true,
      value: {
        name: 'Aurora',
        light: THEME_FILE.light,
        dark: THEME_FILE.dark,
      },
    })

    const invalid = await gallery.loadThemeDocument(
      fakeClient({
        file: async () => ({ ...THEME_FILE, light: { ...THEME_FILE.light, background: 'url(x)' } }),
      }),
      entry
    )
    expect(invalid.ok).toBe(false)
  })

  it('imports a catalog theme into the config folder and selects it', async () => {
    const gallery = await loadGallery()
    const result = await gallery.importThemeFromCatalog(fakeClient(), entry)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(files.has('aurora.json')).toBe(true)
    expect(store.get('clara.colorTheme')).toBe(result.theme.id)
    expect(root.dataset.theme).toBe(result.theme.id)
    expect(root.properties.get('--background')).toBe('#ffffff')
  })

  it('reports a hub fetch failure without storing a theme', async () => {
    const gallery = await loadGallery()
    const result = await gallery.importThemeFromCatalog(
      fakeClient({
        file: async () => {
          throw new Error('registry_unavailable')
        },
      }),
      entry
    )

    expect(result).toMatchObject({ ok: false, message: 'registry_unavailable' })
    expect(files.size).toBe(0)
  })

  it('groups by source and provider and filters shadowed entries', async () => {
    const gallery = await loadGallery()
    const shadowed: ClaraThemeCatalogEntry = {
      ...entry,
      id: 'aurora-dev',
      registryId: 'dev',
      selected: false,
      shadowedBy: { registryId: 'official', version: '1.0.0' },
    }
    const themed = [entry, shadowed]

    expect(gallery.themeRegistryIds(themed)).toEqual(['dev', 'official'])
    expect(gallery.themeProviders(themed)).toEqual(['clara'])
    expect(gallery.groupThemeCatalog(themed)).toEqual([
      { registryId: 'official', provider: 'clara', entries: [entry] },
    ])
    expect(gallery.groupThemeCatalog(themed, { includeShadowed: true })).toHaveLength(2)
    expect(gallery.groupThemeCatalog(themed, { registryId: 'dev', includeShadowed: true })).toEqual(
      [{ registryId: 'dev', provider: 'clara', entries: [shadowed] }]
    )
  })
})
