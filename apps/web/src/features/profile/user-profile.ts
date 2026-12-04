import { notifySettingChanged } from '@/lib/setting-events'

export const USER_PROFILE_KEY = 'clara.userProfile'

export const USER_AVATAR_IDS = ['astronaut', 'robot', 'fox', 'cat', 'owl'] as const

export type UserAvatarId = (typeof USER_AVATAR_IDS)[number]

export const DEFAULT_USER_AVATAR: UserAvatarId = 'astronaut'

const USER_AVATAR_LABELS: Record<UserAvatarId, string> = {
  astronaut: 'Astronaut',
  robot: 'Robot',
  fox: 'Fox',
  cat: 'Cat',
  owl: 'Owl',
}

export const USER_AVATAR_OPTIONS: ReadonlyArray<{ id: UserAvatarId; label: string }> =
  USER_AVATAR_IDS.map((id) => ({ id, label: USER_AVATAR_LABELS[id] }))

/** Swatches offered beside the custom color input. */
export const USER_PROFILE_COLORS = [
  { value: '#7c3aed', label: 'Violet' },
  { value: '#2563eb', label: 'Blue' },
  { value: '#0891b2', label: 'Cyan' },
  { value: '#059669', label: 'Emerald' },
  { value: '#d97706', label: 'Amber' },
  { value: '#ea580c', label: 'Orange' },
  { value: '#e11d48', label: 'Rose' },
  { value: '#475569', label: 'Slate' },
] as const

/**
 * The stored shape keeps null to mean "use the theme or the first avatar", so a
 * later default change still reaches people who only picked one of the two.
 */
type StoredUserProfile = {
  version: 1
  color: string | null
  avatar: UserAvatarId | null
}

export type UserProfile = {
  color: string | null
  avatar: UserAvatarId
}

export type UserProfileUpdate = {
  color?: string | null
  avatar?: UserAvatarId | null
}

let cachedStored: StoredUserProfile | null | undefined
let cachedProfile: UserProfile | null = null
let storageInstalled = false

const listeners = new Set<() => void>()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isUserAvatarId(value: unknown): value is UserAvatarId {
  return typeof value === 'string' && (USER_AVATAR_IDS as readonly string[]).includes(value)
}

/** Accept #rgb or #rrggbb and return a lowercase #rrggbb value. */
export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())
  if (!match) return null
  const digits = match[1]
  const expanded =
    digits.length === 3
      ? digits
          .split('')
          .map((digit) => digit + digit)
          .join('')
      : digits
  return `#${expanded.toLowerCase()}`
}

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(USER_PROFILE_KEY)
  } catch {
    return null
  }
}

function normalizeStored(value: unknown): StoredUserProfile | null {
  if (!isRecord(value) || value.version !== 1) return null

  return {
    version: 1,
    color: normalizeHexColor(value.color),
    avatar: isUserAvatarId(value.avatar) ? value.avatar : null,
  }
}

function loadStored(): StoredUserProfile | null {
  if (cachedStored !== undefined) return cachedStored

  const raw = readRaw()
  if (raw === null) {
    cachedStored = null
    return null
  }

  try {
    cachedStored = normalizeStored(JSON.parse(raw))
  } catch {
    cachedStored = null
  }
  return cachedStored
}

function resolveProfile(stored: StoredUserProfile | null): UserProfile {
  return {
    color: stored?.color ?? null,
    avatar: stored?.avatar ?? DEFAULT_USER_AVATAR,
  }
}

/** The profile to render. Falls back to the theme color and first avatar. */
export function readUserProfile(): UserProfile {
  if (!cachedProfile) cachedProfile = resolveProfile(loadStored())
  return cachedProfile
}

/** The canonical value shared with the hub, or null when this device has none. */
export function readUserProfileValue(): string | null {
  const stored = loadStored()
  return stored ? JSON.stringify(stored) : null
}

export function saveUserProfile(update: UserProfileUpdate): UserProfile {
  const current = loadStored() ?? { version: 1, color: null, avatar: null }
  const next: StoredUserProfile = {
    version: 1,
    color: update.color === undefined ? current.color : normalizeHexColor(update.color),
    avatar:
      update.avatar === undefined
        ? current.avatar
        : isUserAvatarId(update.avatar)
          ? update.avatar
          : null,
  }
  persist(next)
  return readUserProfile()
}

/** Apply a value from settings sync. Rejects malformed documents untouched. */
export function applyUserProfileValue(value: string): boolean {
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    return false
  }

  if (!isRecord(parsed) || parsed.version !== 1) return false
  if (!('color' in parsed) || !('avatar' in parsed)) return false

  const color = parsed.color === null ? null : normalizeHexColor(parsed.color)
  if (parsed.color !== null && color === null) return false

  const avatar = parsed.avatar === null ? null : parsed.avatar
  if (avatar !== null && !isUserAvatarId(avatar)) return false

  persist({ version: 1, color, avatar })
  return true
}

export function subscribeUserProfile(listener: () => void): () => void {
  installStorageListener()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function persist(stored: StoredUserProfile): void {
  cachedStored = stored
  cachedProfile = resolveProfile(stored)

  try {
    window.localStorage.setItem(USER_PROFILE_KEY, JSON.stringify(stored))
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory value.
  }

  notifyListeners()
  notifySettingChanged(USER_PROFILE_KEY)
}

function installStorageListener(): void {
  if (storageInstalled || typeof window === 'undefined') return
  storageInstalled = true

  window.addEventListener('storage', (event) => {
    if (event.key !== USER_PROFILE_KEY && event.key !== null) return
    cachedStored = undefined
    cachedProfile = null
    notifyListeners()
  })
}

function notifyListeners(): void {
  for (const listener of listeners) listener()
}
