import type { ClaraClient } from '@clara/api-client'
import type { ClaraThemeCatalog, ClaraThemeCatalogEntry } from '@clara/api-contract'
import {
  parseThemeFile,
  type StoredTheme,
  type ThemeDefinition,
  type ThemeParseError,
} from '@clara/theme'
import { importCustomTheme, saveColorTheme } from './color-theme'

export type ThemeCatalogSource = Pick<ClaraClient, 'theme'>

export type ThemeDocumentResult =
  { ok: true; value: ThemeDefinition } | { ok: false; errors: ThemeParseError[] }

export type ThemeImportResult =
  { ok: true; theme: StoredTheme } | { ok: false; errors: ThemeParseError[]; message?: string }

export type ThemeGalleryGroup = {
  registryId: string
  provider: string
  entries: ClaraThemeCatalogEntry[]
}

export type ThemeGalleryFilters = {
  registryId?: string
  provider?: string
  includeShadowed?: boolean
}

/** Read the verified catalog the hub serves; the browser never sees a source URL. */
export async function loadThemeCatalog(
  client: ThemeCatalogSource,
  options: { signal?: AbortSignal } = {}
): Promise<ClaraThemeCatalog> {
  return client.theme.catalog(options.signal ? { signal: options.signal } : undefined)
}

/** Fetch one theme file through the hub and validate it as theme data, never CSS. */
export async function loadThemeDocument(
  client: ThemeCatalogSource,
  entry: ClaraThemeCatalogEntry,
  options: { signal?: AbortSignal } = {}
): Promise<ThemeDocumentResult> {
  const document = await fetchThemeFile(client, entry, options)
  return parseThemeFile(document)
}

/**
 * Fetch, validate, store, and select one catalog theme using the existing
 * custom-theme path. A registry theme is data with a generated local id; the
 * stored catalog schema does not change.
 */
export async function importThemeFromCatalog(
  client: ThemeCatalogSource,
  entry: ClaraThemeCatalogEntry
): Promise<ThemeImportResult> {
  let document: unknown
  try {
    document = await fetchThemeFile(client, entry)
  } catch (cause) {
    return {
      ok: false,
      errors: [],
      message: cause instanceof Error ? cause.message : String(cause),
    }
  }

  const parsed = parseThemeFile(document)
  if (!parsed.ok) return parsed

  // importCustomTheme owns id allocation and catalog size checks, so hand it
  // the original document rather than the normalized definition.
  const result = importCustomTheme(document)
  if (!result.ok) return result

  saveColorTheme(result.theme.id)
  return { ok: true, theme: result.theme }
}

function fetchThemeFile(
  client: ThemeCatalogSource,
  entry: ClaraThemeCatalogEntry,
  options: { signal?: AbortSignal } = {}
): Promise<Record<string, unknown>> {
  return client.theme.file(
    {
      registryId: entry.registryId,
      provider: entry.provider,
      product: entry.product,
      version: entry.version,
      file: entry.file,
    },
    options.signal ? { signal: options.signal } : undefined
  )
}

/** Group by source then provider for the gallery, keeping the catalog order. */
export function groupThemeCatalog(
  themes: readonly ClaraThemeCatalogEntry[],
  filters: ThemeGalleryFilters = {}
): ThemeGalleryGroup[] {
  const groups = new Map<string, ThemeGalleryGroup>()
  for (const entry of themes) {
    if (filters.registryId && entry.registryId !== filters.registryId) continue
    if (filters.provider && entry.provider !== filters.provider) continue
    if (!filters.includeShadowed && !entry.selected && entry.shadowedBy) continue

    const key = `${entry.registryId}\u0000${entry.provider}`
    let group = groups.get(key)
    if (!group) {
      group = { registryId: entry.registryId, provider: entry.provider, entries: [] }
      groups.set(key, group)
    }
    group.entries.push(entry)
  }
  return [...groups.values()]
}

export function themeProviders(themes: readonly ClaraThemeCatalogEntry[]): string[] {
  return [...new Set(themes.map((entry) => entry.provider))].sort()
}

export function themeRegistryIds(themes: readonly ClaraThemeCatalogEntry[]): string[] {
  return [...new Set(themes.map((entry) => entry.registryId))].sort()
}

export function themeLabel(entry: ClaraThemeCatalogEntry): string {
  return entry.name?.trim() || entry.id
}

/** A stable key for one catalog file, used for previews and import state. */
export function themeGalleryEntryKey(entry: ClaraThemeCatalogEntry): string {
  return `${entry.registryId}/${entry.provider}/${entry.product}/${entry.version}/${entry.id}/${entry.file}`
}
