import {
  ALL_THEME_TOKEN_NAMES,
  BUILT_IN_THEMES,
  DEFAULT_THEME_ID,
  MAX_CUSTOM_THEMES,
  MAX_THEME_IMPORT_BYTES,
  THEME_SCHEMA_VERSION,
  builtInTheme,
  isCustomThemeId,
  parseActiveTheme,
  parseCustomThemeCatalog,
  parseThemeFile,
  resolveThemeRadius,
  serializeActiveTheme,
  themeRadiusPreset,
  type StoredTheme,
  type ThemeDefinition,
  type ThemeParseError,
  type ThemeTokenName,
  type ThemeVariant,
} from '@clara/theme'
import { notifySettingChanged } from '@/lib/setting-events'
import { isDesktop } from '@/lib/runtime'
import { THEME_KEY } from '@/lib/storage'
import {
  deleteDesktopThemeFile,
  listDesktopThemeFiles,
  writeDesktopThemeFile,
  type DesktopThemeFile,
} from './desktop-theme-files'
import { upgradeStoredTheme, upgradeThemeDefinition } from './theme-upgrades'

export const COLOR_THEME_KEY = 'clara.colorTheme'
export const CUSTOM_THEMES_KEY = 'clara.customThemes'
export const ACTIVE_THEME_KEY = 'clara.activeTheme'
/** Device-local cache of the themes folder, so startup can paint before disk I/O. */
const INSTALLED_THEMES_CACHE_KEY = 'clara.installedThemes'
export const DEFAULT_COLOR_THEME = DEFAULT_THEME_ID
export const MAX_CUSTOM_THEME_COUNT = MAX_CUSTOM_THEMES

export type ColorThemePreview = {
  light: [background: string, primary: string]
  dark: [background: string, primary: string]
}

export type ColorThemeOption = {
  value: string
  label: string
  /** Installed in this device's config folder and removable from Appearance. */
  custom: boolean
  /** The active theme shared from another device, not installed in this folder. */
  shared: boolean
  preview: ColorThemePreview
}

export type CustomThemeImportResult =
  { ok: true; theme: StoredTheme } | { ok: false; errors: ThemeParseError[] }

type InstalledThemeRecord = {
  fileName: string
  theme: StoredTheme
}

let cachedOptions: ColorThemeOption[] | null = null
let cachedSelection: string | null = null
let cachedInstalled: InstalledThemeRecord[] | null = null
let installedErrors: string[] = []
let activeThemeLoaded = false
let cachedActiveTheme: StoredTheme | null = null
let appliedTokens: ThemeTokenName[] = []
let currentMode: ThemeVariant | null = null
let modeObserver: MutationObserver | null = null
let storageInstalled = false
let migrationPromise: Promise<void> | null = null

const selectionListeners = new Set<() => void>()
const catalogListeners = new Set<() => void>()

export function isColorTheme(value: unknown): value is string {
  return typeof value === 'string' && themeById(value) !== undefined
}

export function readColorTheme(): string {
  if (cachedSelection !== null) return cachedSelection

  const stored = readRaw(COLOR_THEME_KEY)
  cachedSelection = stored !== null && themeById(stored) ? stored : DEFAULT_COLOR_THEME
  return cachedSelection
}

/** The color theme list available on this device. */
export function readColorThemes(): ColorThemeOption[] {
  if (cachedOptions) return cachedOptions

  const options: ColorThemeOption[] = []
  const seen = new Set<string>()
  const add = (theme: StoredTheme, custom: boolean, shared: boolean) => {
    if (seen.has(theme.id)) return
    seen.add(theme.id)
    options.push({
      value: theme.id,
      label: theme.name,
      custom,
      shared,
      preview: previewOf(theme),
    })
  }

  for (const theme of BUILT_IN_THEMES) add(theme, false, false)
  for (const record of installedThemes()) add(record.theme, true, false)

  const active = readActiveTheme()
  if (active) add(active, false, true)

  cachedOptions = options
  return cachedOptions
}

export function readInstalledThemeErrors(): string[] {
  if (isDesktop) installedThemes()
  return [...installedErrors]
}

export function applyColorTheme(themeOrId: string | StoredTheme, mode?: ThemeVariant): void {
  const theme =
    typeof themeOrId === 'string'
      ? (themeById(themeOrId) ?? builtInTheme(DEFAULT_THEME_ID))
      : themeOrId
  if (!theme || typeof document === 'undefined') return

  const root = document.documentElement
  clearAppliedTokens(root)
  root.dataset.theme = theme.id
  currentMode = mode ?? resolveMode()
  if (theme.radius) {
    const preset = themeRadiusPreset(theme.radius)
    root.dataset.radius = preset ?? 'custom'
    if (!preset) root.style.setProperty('--radius-base', resolveThemeRadius(theme.radius))
  }

  // Clara stays in the stylesheet so the base palette works before this
  // module runs and follows `.dark` without JavaScript.
  if (theme.id === DEFAULT_THEME_ID) return

  const tokens = theme[currentMode]
  for (const name of ALL_THEME_TOKEN_NAMES) {
    const value = tokens[name]
    if (!value) continue
    root.style.setProperty(`--${name}`, value)
    appliedTokens.push(name)
  }
}

export function saveColorTheme(theme: string): void {
  const selected = themeById(theme) ?? builtInTheme(DEFAULT_THEME_ID)
  if (!selected) return
  cachedSelection = selected.id
  writeRaw(COLOR_THEME_KEY, selected.id)
  writeActiveThemeCache(selected)
  invalidateOptions()
  applyColorTheme(selected)
  notifyCatalog()
  notifySelection()
  notifySettingChanged(COLOR_THEME_KEY)
  notifySettingChanged(ACTIVE_THEME_KEY)
}

export function subscribeColorTheme(listener: () => void): () => void {
  installStorageListener()
  selectionListeners.add(listener)
  return () => selectionListeners.delete(listener)
}

export function subscribeColorThemes(listener: () => void): () => void {
  installStorageListener()
  catalogListeners.add(listener)
  return () => catalogListeners.delete(listener)
}

export function initColorTheme(): void {
  applyColorTheme(readColorTheme())
  watchMode()
  installStorageListener()
  ensureActiveThemeCache()
  if (isDesktop) void refreshInstalledThemes()
}

/** Reload the themes folder and reapply the stored selection if it now resolves. */
export async function refreshInstalledThemes(): Promise<void> {
  if (!isDesktop) return
  try {
    await migrateLegacyCustomThemes()
    const files = await listDesktopThemeFiles()
    applyInstalledFiles(files)
    reapplyStoredSelection()
  } catch (cause) {
    installedErrors = [cause instanceof Error ? cause.message : String(cause)]
  }
}

/**
 * Validate and save one theme in this device's config folder. Browser/PWA
 * clients have no theme folder and only use the active shared theme or Clara.
 */
export async function importCustomTheme(
  input: unknown,
  options: { fileName?: string } = {}
): Promise<CustomThemeImportResult> {
  const parsed = parseThemeFile(input)
  if (!parsed.ok) return parsed

  if (!isDesktop) {
    return {
      ok: false,
      errors: [
        {
          path: 'theme',
          message:
            'This device can only use the active shared theme. Use Clara Desktop to save themes.',
        },
      ],
    }
  }

  try {
    await migrateLegacyCustomThemes()
  } catch {
    // Migration retries on the next refresh; installing a new file still works.
  }

  let files: DesktopThemeFile[]
  try {
    files = await listDesktopThemeFiles()
  } catch (cause) {
    return {
      ok: false,
      errors: [
        { path: 'theme', message: errorText(cause, 'This browser could not store the theme.') },
      ],
    }
  }

  if (files.length >= MAX_CUSTOM_THEMES) {
    return {
      ok: false,
      errors: [
        { path: 'themes', message: `You can keep at most ${MAX_CUSTOM_THEMES} custom themes.` },
      ],
    }
  }

  const definition = upgradeThemeDefinition(parsed.value)
  const stem = safeThemeStem(options.fileName ?? definition.name)
  const fileName = nextAvailableFileName(
    stem,
    files.map((file) => file.fileName)
  )
  const document = themeDocument(definition)

  try {
    const saved = await writeDesktopThemeFile(fileName, `${JSON.stringify(document, null, 2)}\n`)
    await refreshInstalledThemes()
    const record = installedThemes().find(
      (item) => item.fileName.toLowerCase() === saved.toLowerCase()
    )
    const theme = record?.theme ?? { id: installedThemeId(saved), ...definition }
    return { ok: true, theme }
  } catch (cause) {
    return {
      ok: false,
      errors: [
        { path: 'theme', message: errorText(cause, 'This browser could not store the theme.') },
      ],
    }
  }
}

export async function removeCustomTheme(id: string): Promise<boolean> {
  if (!isDesktop || !isCustomThemeId(id)) return false

  const record = installedThemes().find((item) => item.theme.id === id)
  if (!record) return false
  try {
    await deleteDesktopThemeFile(record.fileName)
  } catch {
    return false
  }

  try {
    await refreshInstalledThemes()
  } catch {
    // The file is gone even if refreshing the list failed.
  }
  if (readRaw(COLOR_THEME_KEY) === id) saveColorTheme(DEFAULT_COLOR_THEME)
  return true
}

/** The synced active theme document, or null when this device cannot resolve it yet. */
export function readActiveThemeSyncValue(): string | null {
  const stored = readRaw(COLOR_THEME_KEY)
  if (stored !== null && !themeById(stored)) return null

  const selected = themeById(readColorTheme()) ?? builtInTheme(DEFAULT_THEME_ID)
  if (!selected) return null
  return serializeActiveTheme(selected)
}

/** Apply one validated active theme from the hub and cache it on this device. */
export function applyActiveThemeSyncValue(value: string): boolean {
  let input: unknown
  try {
    input = JSON.parse(value)
  } catch {
    return false
  }

  const parsed = parseActiveTheme(input)
  if (!parsed.ok) return false

  const theme = parsed.value
  writeActiveThemeCache(theme)
  writeRaw(COLOR_THEME_KEY, theme.id)
  cachedSelection = theme.id
  invalidateOptions()
  applyColorTheme(theme)
  notifyCatalog()
  notifySelection()
  notifySettingChanged(COLOR_THEME_KEY)
  notifySettingChanged(ACTIVE_THEME_KEY)
  return true
}

function themeById(id: string): StoredTheme | undefined {
  const builtIn = builtInTheme(id)
  if (builtIn) return builtIn

  const active = readActiveTheme()
  if (active?.id === id) return active

  return installedThemes().find((record) => record.theme.id === id)?.theme
}

function installedThemes(): InstalledThemeRecord[] {
  if (!isDesktop) return []
  if (cachedInstalled === null) {
    const files = readCachedInstalledFiles()
    const parsed = parseInstalledFiles(files)
    cachedInstalled = parsed.records
    installedErrors = parsed.errors
  }
  return cachedInstalled
}

function applyInstalledFiles(files: DesktopThemeFile[]): void {
  const sorted = [...files].sort((left, right) => left.fileName.localeCompare(right.fileName))
  const parsed = parseInstalledFiles(sorted)
  cachedInstalled = parsed.records
  installedErrors = parsed.errors
  writeRaw(INSTALLED_THEMES_CACHE_KEY, JSON.stringify(sorted))
  invalidateCatalog()
}

function parseInstalledFiles(files: readonly DesktopThemeFile[]): {
  records: InstalledThemeRecord[]
  errors: string[]
} {
  const records: InstalledThemeRecord[] = []
  const errors: string[] = []
  for (const file of files) {
    const theme = parseInstalledTheme(file)
    if (typeof theme === 'string') {
      errors.push(`${file.fileName}: ${theme}`)
      continue
    }
    records.push({ fileName: file.fileName, theme })
  }
  return { records, errors }
}

function parseInstalledTheme(file: DesktopThemeFile): StoredTheme | string {
  if (file.content.length > MAX_THEME_IMPORT_BYTES) return 'file is too large'
  let document: unknown
  try {
    document = JSON.parse(file.content)
  } catch {
    return 'not valid JSON'
  }
  const parsed = parseThemeFile(document)
  if (!parsed.ok) {
    return parsed.errors.map((error) => `${error.path} ${error.message}`).join('; ')
  }
  return {
    id: installedThemeId(file.fileName),
    ...upgradeThemeDefinition(parsed.value),
  }
}

function readCachedInstalledFiles(): DesktopThemeFile[] {
  const raw = readRaw(INSTALLED_THEMES_CACHE_KEY)
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const files: DesktopThemeFile[] = []
    for (const entry of parsed) {
      if (!isRecord(entry)) continue
      if (typeof entry.fileName !== 'string' || typeof entry.content !== 'string') continue
      files.push({ fileName: entry.fileName, content: entry.content })
    }
    return files
  } catch {
    return []
  }
}

function readActiveTheme(): StoredTheme | null {
  if (activeThemeLoaded) return cachedActiveTheme
  activeThemeLoaded = true

  const raw = readRaw(ACTIVE_THEME_KEY)
  if (!raw) {
    cachedActiveTheme = null
    return null
  }

  try {
    const parsed = parseActiveTheme(JSON.parse(raw))
    cachedActiveTheme = parsed.ok ? parsed.value : null
  } catch {
    cachedActiveTheme = null
  }
  return cachedActiveTheme
}

function writeActiveThemeCache(theme: StoredTheme): void {
  writeRaw(ACTIVE_THEME_KEY, serializeActiveTheme(theme))
  cachedActiveTheme = theme
  activeThemeLoaded = true
}

function ensureActiveThemeCache(): void {
  const raw = readRaw(ACTIVE_THEME_KEY)
  if (raw !== null) {
    readActiveTheme()
    return
  }
  const stored = readRaw(COLOR_THEME_KEY)
  const theme = stored === null ? builtInTheme(DEFAULT_THEME_ID) : themeById(stored)
  if (theme) writeActiveThemeCache(theme)
}

function reapplyStoredSelection(): void {
  const stored = readRaw(COLOR_THEME_KEY)
  const resolved = stored === null ? undefined : themeById(stored)
  if (stored !== null && !resolved) {
    cachedSelection = DEFAULT_COLOR_THEME
    writeRaw(COLOR_THEME_KEY, DEFAULT_COLOR_THEME)
    const fallback = builtInTheme(DEFAULT_THEME_ID)
    if (fallback) {
      writeActiveThemeCache(fallback)
      applyColorTheme(fallback)
    }
  } else {
    cachedSelection = stored ?? DEFAULT_COLOR_THEME
    const selected = resolved ?? themeById(DEFAULT_COLOR_THEME) ?? builtInTheme(DEFAULT_THEME_ID)
    if (selected) {
      writeActiveThemeCache(selected)
      applyColorTheme(selected)
    }
  }
  notifyCatalog()
  notifySelection()
  notifySettingChanged(COLOR_THEME_KEY)
  notifySettingChanged(ACTIVE_THEME_KEY)
}

async function migrateLegacyCustomThemes(): Promise<void> {
  if (migrationPromise) return migrationPromise
  migrationPromise = doMigrateLegacyCustomThemes().finally(() => {
    migrationPromise = null
  })
  return migrationPromise
}

async function doMigrateLegacyCustomThemes(): Promise<void> {
  const raw = readRaw(CUSTOM_THEMES_KEY)
  if (!raw) return

  let parsed: ReturnType<typeof parseCustomThemeCatalog>
  try {
    parsed = parseCustomThemeCatalog(JSON.parse(raw))
  } catch {
    return
  }
  if (!parsed.ok) return

  const files = await listDesktopThemeFiles()
  const existing = new Set(files.map((file) => file.fileName.toLowerCase()))
  let complete = true

  for (const theme of parsed.value.themes) {
    const upgraded = upgradeStoredTheme(theme)
    const fileName = `${safeThemeStem(upgraded.id)}.json`
    if (existing.has(fileName.toLowerCase())) continue
    try {
      const saved = await writeDesktopThemeFile(
        fileName,
        `${JSON.stringify(themeDocument(upgraded), null, 2)}\n`
      )
      existing.add(saved.toLowerCase())
    } catch {
      complete = false
      break
    }
  }

  if (complete) removeRaw(CUSTOM_THEMES_KEY)
}

function themeDocument(theme: ThemeDefinition): Record<string, unknown> {
  return {
    schemaVersion: THEME_SCHEMA_VERSION,
    name: theme.name,
    ...(theme.radius ? { radius: theme.radius } : {}),
    light: theme.light,
    dark: theme.dark,
  }
}

function safeThemeStem(value: string): string {
  const stem = value
    .trim()
    .toLowerCase()
    .replace(/\.json$/i, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return stem || 'theme'
}

function nextAvailableFileName(stem: string, existing: readonly string[]): string {
  const taken = new Set(existing.map((file) => file.toLowerCase()))
  let candidate = `${stem}.json`
  let suffix = 2
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${stem}-${suffix}.json`
    suffix += 1
  }
  return candidate
}

/** Stable id for a theme file: its own custom id stem or a hash of the file stem. */
export function installedThemeId(fileName: string): string {
  const stem = fileName.replace(/\.json$/i, '')
  if (isCustomThemeId(stem)) return stem
  return `custom-${hash8(stem)}`
}

function hash8(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function previewOf(theme: StoredTheme): ColorThemePreview {
  return {
    light: [theme.light.background ?? '#ffffff', theme.light.primary ?? '#343434'],
    dark: [theme.dark.background ?? '#252525', theme.dark.primary ?? '#e5e5e5'],
  }
}

function clearAppliedTokens(root: HTMLElement): void {
  for (const name of appliedTokens) root.style.removeProperty(`--${name}`)
  appliedTokens = []
  root.style.removeProperty('--radius-base')
  delete root.dataset.radius
}

function resolveMode(): ThemeVariant {
  if (document.documentElement.classList.contains('dark')) return 'dark'

  const stored = readRaw(THEME_KEY)
  if (stored === 'dark') return 'dark'
  if (stored === 'light') return 'light'

  return typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

function watchMode(): void {
  if (typeof window === 'undefined' || modeObserver) return

  currentMode = resolveMode()
  modeObserver = new MutationObserver(reapplyForMode)
  modeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  })

  if (typeof window.matchMedia === 'function') {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', reapplyForMode)
  }
}

function reapplyForMode(): void {
  const mode = resolveMode()
  if (mode === currentMode) return
  currentMode = mode
  applyColorTheme(readColorTheme())
}

function installStorageListener(): void {
  if (storageInstalled || typeof window === 'undefined') return

  storageInstalled = true
  window.addEventListener('storage', (event) => {
    if (event.key === ACTIVE_THEME_KEY) {
      activeThemeLoaded = false
      cachedActiveTheme = null
      invalidateCatalog()
      applyColorTheme(readColorTheme())
      notifyCatalog()
      notifySelection()
      return
    }
    if (event.key === COLOR_THEME_KEY) {
      invalidateSelection()
      applyColorTheme(readColorTheme())
      notifySelection()
    }
  })
}

function invalidateCatalog(): void {
  cachedOptions = null
  cachedSelection = null
}

function invalidateOptions(): void {
  cachedOptions = null
}

function invalidateSelection(): void {
  cachedSelection = null
}

function notifySelection(): void {
  for (const listener of selectionListeners) listener()
}

function notifyCatalog(): void {
  for (const listener of catalogListeners) listener()
}

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeRaw(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

function removeRaw(key: string): void {
  try {
    if (typeof window.localStorage.removeItem === 'function') {
      window.localStorage.removeItem(key)
    }
  } catch {
    // Storage can be unavailable; the migration is best effort.
  }
}

function errorText(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) return cause.message
  if (typeof cause === 'string' && cause) return cause
  return fallback
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
