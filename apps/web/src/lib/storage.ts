import { parseThreadFilter, type ThreadFilter } from '@/features/threads/thread-filter'
import { normalizeProjectFilter, type ProjectFilter } from '@/lib/project-filter'
import { notifySettingChanged } from '@/lib/setting-events'
import { designViewportSize } from '@/lib/ui-scale'

export const LAST_SPACE_KEY = 'clara.lastSpace'

export function readLastSpace(): string | null {
  return window.localStorage.getItem(LAST_SPACE_KEY)
}

export function saveLastSpace(spaceID: string): void {
  window.localStorage.setItem(LAST_SPACE_KEY, spaceID)
  notifySettingChanged(LAST_SPACE_KEY)
}

export const ACTIVE_SPACE_LIMIT = 5
export const ACTIVE_SPACES_KEY = 'clara.activeSpaces'

/** The distinct spaces kept in the sidebar, in the order they were chosen. */
export function readActiveSpaces(): string[] {
  if (typeof window === 'undefined') return []
  const raw = window.localStorage.getItem(ACTIVE_SPACES_KEY)
  if (!raw) return []
  try {
    return normalizeActiveSpaceIDs(JSON.parse(raw) as unknown)
  } catch {
    return []
  }
}

export function saveActiveSpaces(spaceIDs: readonly string[]): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(ACTIVE_SPACES_KEY, JSON.stringify(normalizeActiveSpaceIDs(spaceIDs)))
}

/** Drop empty and repeated IDs and stop at the selection limit. */
export function normalizeActiveSpaceIDs(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const next: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue
    seen.add(item)
    next.push(item)
    if (next.length === ACTIVE_SPACE_LIMIT) break
  }
  return next
}

const LAST_PROJECT_PREFIX = 'clara.lastProject:'

/** The project most recently used in a space. */
export function readLastProject(spaceID: string): string | null {
  if (typeof window === 'undefined') return null
  return window.localStorage.getItem(`${LAST_PROJECT_PREFIX}${spaceID}`)
}

export function saveLastProject(spaceID: string, projectID: string): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(`${LAST_PROJECT_PREFIX}${spaceID}`, projectID)
}

const LAST_LOCATION_PREFIX = 'clara.lastLocation:'

/** The location most recently used to start work in a project. */
export function readLastLocation(projectID: string): string | null {
  if (typeof window === 'undefined') return null
  return window.localStorage.getItem(`${LAST_LOCATION_PREFIX}${projectID}`)
}

export function saveLastLocation(projectID: string, locationID: string): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(`${LAST_LOCATION_PREFIX}${projectID}`, locationID)
}

const START_FALLBACK_PREFIX = 'clara.startFallback:'

/** Why a draft opened outside the project last used; kept until it is settled. */
export function readStartFallback(threadID: string): string | null {
  if (typeof window === 'undefined') return null
  return window.localStorage.getItem(`${START_FALLBACK_PREFIX}${threadID}`)
}

export function saveStartFallback(threadID: string, value: string | null): void {
  if (typeof window === 'undefined') return
  const key = `${START_FALLBACK_PREFIX}${threadID}`
  if (value === null) window.localStorage.removeItem(key)
  else window.localStorage.setItem(key, value)
}

const PROJECT_FILTER_PREFIX = 'clara.projectFilter:'

/** The project filter for one space. `null` means every project is visible. */
export function readProjectFilter(spaceID: string): ProjectFilter {
  if (typeof window === 'undefined') return null
  const raw = window.localStorage.getItem(`${PROJECT_FILTER_PREFIX}${spaceID}`)
  if (!raw) return null
  try {
    return normalizeProjectFilter(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

export function saveProjectFilter(spaceID: string, filter: ProjectFilter): void {
  if (typeof window === 'undefined') return
  const key = `${PROJECT_FILTER_PREFIX}${spaceID}`
  const normalized = filter === null ? null : normalizeProjectFilter(filter)
  if (normalized === null) {
    window.localStorage.removeItem(key)
  } else {
    window.localStorage.setItem(key, JSON.stringify(normalized))
  }
  notifySettingChanged(key)
}

const THREAD_FILTER_PREFIX = 'clara.threadFilter.v1:'

/** The thread filter expression for one space. `null` means every thread is shown. */
export function readThreadFilter(spaceID: string): ThreadFilter | null {
  if (typeof window === 'undefined') return null
  const raw = window.localStorage.getItem(`${THREAD_FILTER_PREFIX}${spaceID}`)
  if (!raw) return null
  try {
    return parseThreadFilter(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

export function saveThreadFilter(spaceID: string, filter: ThreadFilter | null): void {
  if (typeof window === 'undefined') return
  const key = `${THREAD_FILTER_PREFIX}${spaceID}`
  const normalized = filter === null ? null : parseThreadFilter(filter)
  if (normalized === null) {
    window.localStorage.removeItem(key)
  } else {
    window.localStorage.setItem(key, JSON.stringify(normalized))
  }
  notifySettingChanged(key)
}

export const GROUP_THREADS_BY_PROJECT_KEY = 'clara.groupThreadsByProject'

/** Device-local: whether the sidebar groups threads under their projects. */
export function readGroupThreadsByProject(): boolean {
  if (typeof window === 'undefined') return false
  return window.localStorage.getItem(GROUP_THREADS_BY_PROJECT_KEY) === 'on'
}

export function saveGroupThreadsByProject(group: boolean): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(GROUP_THREADS_BY_PROJECT_KEY, group ? 'on' : 'off')
  notifySettingChanged(GROUP_THREADS_BY_PROJECT_KEY)
}

export const SIDEBAR_WIDTH_MIN = 208
export const SIDEBAR_WIDTH_DEFAULT = 288
export const SIDEBAR_WIDTH_MAX = 480

const SIDEBAR_WIDTH_KEY = 'clara.sidebarWidth'

export function readSidebarWidth(): number {
  const raw = window.localStorage.getItem(SIDEBAR_WIDTH_KEY)
  if (!raw) return SIDEBAR_WIDTH_DEFAULT
  const value = Number.parseInt(raw, 10)
  if (!Number.isFinite(value)) return SIDEBAR_WIDTH_DEFAULT
  return Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, value))
}

export function saveSidebarWidth(width: number): void {
  const clamped = Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, Math.round(width)))
  window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamped))
}

export const SIDE_PANEL_WIDTH_MIN = 240
export const SIDE_PANEL_WIDTH_DEFAULT = 320
export const SIDE_PANEL_WIDTH_MAX = 640

const SIDE_PANEL_WIDTH_KEY = 'clara.sidePanelWidth'

export function readSidePanelWidth(): number {
  const raw = window.localStorage.getItem(SIDE_PANEL_WIDTH_KEY)
  if (!raw) return SIDE_PANEL_WIDTH_DEFAULT
  const value = Number.parseInt(raw, 10)
  if (!Number.isFinite(value)) return SIDE_PANEL_WIDTH_DEFAULT
  return Math.min(SIDE_PANEL_WIDTH_MAX, Math.max(SIDE_PANEL_WIDTH_MIN, value))
}

export function saveSidePanelWidth(width: number): void {
  const clamped = Math.min(SIDE_PANEL_WIDTH_MAX, Math.max(SIDE_PANEL_WIDTH_MIN, Math.round(width)))
  window.localStorage.setItem(SIDE_PANEL_WIDTH_KEY, String(clamped))
}

export type SidebarSection = 'attention' | 'working' | 'drafts' | 'snoozed' | 'archived' | 'spaces'
type LegacySidebarSection = 'inbox' | 'outbox'

const SIDEBAR_SECTIONS_KEY = 'clara.sidebarSections'
const SIDEBAR_SECTIONS_DEFAULT: Record<SidebarSection, boolean> = {
  attention: true,
  working: true,
  drafts: true,
  snoozed: false,
  archived: false,
  spaces: true,
}

export function readSidebarSections(): Record<SidebarSection, boolean> {
  const raw = window.localStorage.getItem(SIDEBAR_SECTIONS_KEY)
  if (!raw) return { ...SIDEBAR_SECTIONS_DEFAULT }
  try {
    const value = JSON.parse(raw) as Partial<Record<SidebarSection | LegacySidebarSection, boolean>>
    // Saved state from before the rename used the mailbox names.
    const attention = value.attention ?? value.inbox
    const working = value.working ?? value.outbox
    return {
      attention: typeof attention === 'boolean' ? attention : SIDEBAR_SECTIONS_DEFAULT.attention,
      working: typeof working === 'boolean' ? working : SIDEBAR_SECTIONS_DEFAULT.working,
      drafts: typeof value.drafts === 'boolean' ? value.drafts : SIDEBAR_SECTIONS_DEFAULT.drafts,
      snoozed:
        typeof value.snoozed === 'boolean' ? value.snoozed : SIDEBAR_SECTIONS_DEFAULT.snoozed,
      archived:
        typeof value.archived === 'boolean' ? value.archived : SIDEBAR_SECTIONS_DEFAULT.archived,
      spaces: typeof value.spaces === 'boolean' ? value.spaces : SIDEBAR_SECTIONS_DEFAULT.spaces,
    }
  } catch {
    return { ...SIDEBAR_SECTIONS_DEFAULT }
  }
}

export function saveSidebarSections(sections: Record<SidebarSection, boolean>): void {
  window.localStorage.setItem(SIDEBAR_SECTIONS_KEY, JSON.stringify(sections))
}

const COMPOSER_TABS_KEY = 'clara.composerTabs'
const DRAFT_PREFIX = 'clara.draft.'

/** Stored as JSON; `composer-tabs` owns the validation. */
export function readComposerTabsRaw(): string | null {
  return window.localStorage.getItem(COMPOSER_TABS_KEY)
}

export function saveComposerTabsRaw(value: string): void {
  window.localStorage.setItem(COMPOSER_TABS_KEY, value)
}

export const THREAD_ID_VERSION_KEY = 'clara.threadIdVersion'
export const THREAD_ID_VERSION = '2'

/**
 * Drafts and composer tabs were once keyed by adapter session IDs. The hub now
 * owns public thread IDs, so those entries can never resolve again. Clear them
 * once, leaving every other setting alone, and record the version so this is a
 * no-op afterwards.
 */
export function migrateThreadIdKeys(): void {
  if (typeof window === 'undefined') return
  try {
    const storage = window.localStorage
    if (storage.getItem(THREAD_ID_VERSION_KEY) === THREAD_ID_VERSION) return
    if (
      typeof storage.removeItem !== 'function' ||
      typeof storage.setItem !== 'function' ||
      typeof storage.key !== 'function' ||
      typeof storage.length !== 'number'
    ) {
      return
    }

    const stale: string[] = []
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key?.startsWith(DRAFT_PREFIX)) stale.push(key)
    }
    for (const key of stale) storage.removeItem(key)
    storage.removeItem(COMPOSER_TABS_KEY)
    storage.setItem(THREAD_ID_VERSION_KEY, THREAD_ID_VERSION)
  } catch {
    // Storage can be unavailable; the migration is best effort.
  }
}

migrateThreadIdKeys()

export const COMPOSER_HEIGHT_MIN = 176
/** Three-line minimum when the compact touch toolbar is taller. */
export const COMPOSER_HEIGHT_MIN_COMPACT = 212
export const COMPOSER_HEIGHT_MAX = 720

/** Room the dock must leave for the chat header, thread, and usage bar. */
const COMPOSER_HEIGHT_RESERVED = 200

const COMPOSER_HEIGHT_KEY = 'clara.composerHeight'
/** Device-local: the last height the user set above the minimum. */
const COMPOSER_HEIGHT_CUSTOM_KEY = 'clara.composerHeightCustom'

/** The smallest dock that still shows three editor lines at this width. */
export function composerHeightMin(viewportWidth: number): number {
  return viewportWidth >= 768 ? COMPOSER_HEIGHT_MIN : COMPOSER_HEIGHT_MIN_COMPACT
}

/** The tallest the dock may grow without covering the whole thread. */
export function composerHeightMax(viewportHeight: number, viewportWidth: number): number {
  return Math.max(
    composerHeightMin(viewportWidth),
    Math.min(COMPOSER_HEIGHT_MAX, Math.round(viewportHeight - COMPOSER_HEIGHT_RESERVED))
  )
}

export function clampComposerHeight(
  height: number,
  viewportHeight: number,
  viewportWidth: number
): number {
  return Math.min(
    composerHeightMax(viewportHeight, viewportWidth),
    Math.max(composerHeightMin(viewportWidth), Math.round(height))
  )
}

export function readComposerHeight(): number {
  const viewport = designViewportSize()
  const raw = window.localStorage.getItem(COMPOSER_HEIGHT_KEY)
  if (!raw) return clampComposerHeight(COMPOSER_HEIGHT_MIN, viewport.height, viewport.width)
  const value = Number.parseInt(raw, 10)
  if (!Number.isFinite(value))
    return clampComposerHeight(COMPOSER_HEIGHT_MIN, viewport.height, viewport.width)
  return clampComposerHeight(value, viewport.height, viewport.width)
}

export function saveComposerHeight(height: number): void {
  const viewport = designViewportSize()
  window.localStorage.setItem(
    COMPOSER_HEIGHT_KEY,
    String(clampComposerHeight(height, viewport.height, viewport.width))
  )
}

/** The last custom height, or null before the user has set one. */
export function readComposerHeightCustom(): number | null {
  const raw = window.localStorage.getItem(COMPOSER_HEIGHT_CUSTOM_KEY)
  if (!raw) return null
  const value = Number.parseInt(raw, 10)
  if (!Number.isFinite(value)) return null
  const viewport = designViewportSize()
  return clampComposerHeight(value, viewport.height, viewport.width)
}

export function saveComposerHeightCustom(height: number): void {
  const viewport = designViewportSize()
  window.localStorage.setItem(
    COMPOSER_HEIGHT_CUSTOM_KEY,
    String(clampComposerHeight(height, viewport.height, viewport.width))
  )
}

/**
 * Double-click target for the composer handle. A taller dock collapses to the
 * minimum; a dock already at the minimum returns to the last custom height.
 * Null means there is nothing to restore, so the height stays where it is.
 */
export function nextComposerHeightOnToggle(
  current: number,
  minimum: number,
  custom: number | null
): number | null {
  if (current !== minimum) return minimum
  if (custom === null || custom <= minimum) return null
  return custom
}

export const THEME_KEY = 'clara.theme'
const THEME_VALUES = ['light', 'dark', 'system'] as const

export type ThemeMode = (typeof THEME_VALUES)[number]

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (THEME_VALUES as readonly string[]).includes(value)
}

export function saveTheme(theme: ThemeMode): void {
  window.localStorage.setItem(THEME_KEY, theme)
}

export type SidePanelTab = 'info' | 'related' | 'activity' | 'files'

export function readSidePanelTab(): SidePanelTab {
  const value = window.localStorage.getItem('clara.sidePanelTab')
  // Notes and Cases moved into the Related tab, and legacy terminal and git values map to Info.
  if (value === 'notes' || value === 'cases') return 'related'
  return value === 'activity' || value === 'files' || value === 'related' ? value : 'info'
}

export function saveSidePanelTab(tab: SidePanelTab): void {
  window.localStorage.setItem('clara.sidePanelTab', tab)
}

export type SidePanelAccordion =
  | 'threadInfo'
  | 'threadDetails'
  | 'usage'
  | 'git'
  | 'toolCalls'
  | 'gitCommits'
  | 'artifacts'
  | 'links'
  | 'cases'
  | 'files'
  | 'notes'
  | 'subagents'
  | 'plan'

const SIDE_PANEL_ACCORDIONS_KEY = 'clara.sidePanelAccordions'
const SIDE_PANEL_ACCORDIONS_DEFAULT: Record<SidePanelAccordion, boolean> = {
  threadInfo: true,
  threadDetails: false,
  usage: true,
  git: true,
  toolCalls: true,
  gitCommits: false,
  artifacts: true,
  links: true,
  cases: true,
  files: true,
  notes: true,
  subagents: true,
  plan: true,
}

/** Open state for the side panel accordions, shared across threads. */
export function readSidePanelAccordions(): Record<SidePanelAccordion, boolean> {
  if (typeof window === 'undefined') return { ...SIDE_PANEL_ACCORDIONS_DEFAULT }
  const raw = window.localStorage.getItem(SIDE_PANEL_ACCORDIONS_KEY)
  if (!raw) return { ...SIDE_PANEL_ACCORDIONS_DEFAULT }
  try {
    const stored = JSON.parse(raw) as Partial<Record<SidePanelAccordion, unknown>>
    const next = { ...SIDE_PANEL_ACCORDIONS_DEFAULT }
    for (const key of Object.keys(next) as SidePanelAccordion[]) {
      const value = stored[key]
      if (typeof value === 'boolean') next[key] = value
    }
    return next
  } catch {
    return { ...SIDE_PANEL_ACCORDIONS_DEFAULT }
  }
}

export function saveSidePanelAccordions(accordions: Record<SidePanelAccordion, boolean>): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(SIDE_PANEL_ACCORDIONS_KEY, JSON.stringify(accordions))
}

const SHOW_HIDDEN_FILES_KEY = 'clara.showHiddenFiles'

/** Whether the file tree lists dotfiles and dot folders; on until turned off. */
export function readShowHiddenFiles(): boolean {
  if (typeof window === 'undefined') return true
  return window.localStorage.getItem(SHOW_HIDDEN_FILES_KEY) !== 'off'
}

export function saveShowHiddenFiles(show: boolean): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(SHOW_HIDDEN_FILES_KEY, show ? 'on' : 'off')
}

const FILES_CHANGES_VIEW_KEY = 'clara.filesChangesView'
const FILES_CHANGES_FLAT_KEY = 'clara.filesChangesFlat'

/** Whether Files lists only changed files and opens them as diffs. */
export function readFilesChangesView(): boolean {
  if (typeof window === 'undefined') return false
  return window.localStorage.getItem(FILES_CHANGES_VIEW_KEY) === 'on'
}

export function saveFilesChangesView(on: boolean): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(FILES_CHANGES_VIEW_KEY, on ? 'on' : 'off')
}

/** Whether changed files are one flat list instead of a tree. */
export function readFilesChangesFlat(): boolean {
  if (typeof window === 'undefined') return false
  return window.localStorage.getItem(FILES_CHANGES_FLAT_KEY) === 'on'
}

export function saveFilesChangesFlat(on: boolean): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(FILES_CHANGES_FLAT_KEY, on ? 'on' : 'off')
}

export function readDraft(threadID: string): string {
  return window.localStorage.getItem(`${DRAFT_PREFIX}${threadID}`) ?? ''
}

const OWN_DRAFTS_KEY = 'clara.ownDrafts'
const OWN_DRAFTS_LIMIT = 50

/**
 * Untitled drafts created in this browser, newest first. Unsent text never
 * leaves the browser it was typed in, so only that browser can tell whether a
 * draft is really empty.
 */
export function readOwnDrafts(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(OWN_DRAFTS_KEY) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter((item): item is string => typeof item === 'string')
  } catch {
    return []
  }
}

export function rememberOwnDraft(threadID: string): void {
  saveOwnDrafts([threadID, ...readOwnDrafts().filter((id) => id !== threadID)])
}

export function forgetOwnDraft(threadID: string): void {
  const current = readOwnDrafts()
  if (current.includes(threadID)) saveOwnDrafts(current.filter((id) => id !== threadID))
}

function saveOwnDrafts(threadIDs: readonly string[]): void {
  try {
    window.localStorage.setItem(
      OWN_DRAFTS_KEY,
      JSON.stringify(threadIDs.slice(0, OWN_DRAFTS_LIMIT))
    )
  } catch {
    // Without the record the draft is only never reused or cleaned up.
  }
}

export function saveDraft(threadID: string, text: string): void {
  if (text.trim().length === 0) {
    window.localStorage.removeItem(`${DRAFT_PREFIX}${threadID}`)
    return
  }
  window.localStorage.setItem(`${DRAFT_PREFIX}${threadID}`, text)
}
