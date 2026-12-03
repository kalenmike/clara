import { notifySettingChanged } from '@/lib/setting-events'

export const VERBOSITY_KEY = 'clara.verbosity'

/** The old internal-output toggle; migrated once when the new key is absent. */
const LEGACY_INTERNAL_MESSAGES_KEY = 'clara.internalMessages'

export const VERBOSITY_LEVELS = ['focus', 'activity', 'debug'] as const

export type VerbosityLevel = (typeof VERBOSITY_LEVELS)[number]

export type Verbosity = Record<VerbosityLevel, boolean>

export const DEFAULT_VERBOSITY: Verbosity = {
  focus: true,
  activity: false,
  debug: false,
}

export type VerbosityOption = {
  id: VerbosityLevel
  label: string
  description: string
}

export const VERBOSITY_OPTIONS: readonly VerbosityOption[] = [
  {
    id: 'focus',
    label: 'Focus',
    description: 'Prompts, replies, errors, and approvals',
  },
  {
    id: 'activity',
    label: 'Activity',
    description: 'Thinking, tool calls, and results',
  },
  {
    id: 'debug',
    label: 'Debug',
    description: 'Navigation, agent changes, and system notices',
  },
]

let cached: Verbosity | null = null
const listeners = new Set<() => void>()

function cloneDefaults(): Verbosity {
  return { ...DEFAULT_VERBOSITY }
}

/** Fill missing or invalid levels from the default so older values stay usable. */
export function normalizeVerbosity(value: unknown): Verbosity {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return cloneDefaults()

  const record = value as Record<string, unknown>
  return {
    focus: typeof record.focus === 'boolean' ? record.focus : DEFAULT_VERBOSITY.focus,
    activity: typeof record.activity === 'boolean' ? record.activity : DEFAULT_VERBOSITY.activity,
    debug: typeof record.debug === 'boolean' ? record.debug : DEFAULT_VERBOSITY.debug,
  }
}

/** A complete value that a sync peer may apply. */
export function isVerbosityValue(value: unknown): value is Verbosity {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return VERBOSITY_LEVELS.every((level) => typeof record[level] === 'boolean')
}

function readLegacyVerbosity(): Verbosity | null {
  try {
    if (window.localStorage.getItem(LEGACY_INTERNAL_MESSAGES_KEY) !== 'shown') return null
    return { focus: true, activity: true, debug: false }
  } catch {
    return null
  }
}

export function readVerbosity(): Verbosity {
  if (cached) return cached

  try {
    const raw = window.localStorage.getItem(VERBOSITY_KEY)
    cached = raw ? normalizeVerbosity(JSON.parse(raw)) : (readLegacyVerbosity() ?? cloneDefaults())
  } catch {
    cached = cloneDefaults()
  }

  return cached
}

export function saveVerbosity(next: Verbosity): void {
  cached = normalizeVerbosity(next)

  try {
    window.localStorage.setItem(VERBOSITY_KEY, JSON.stringify(cached))
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }

  for (const listener of listeners) listener()
  notifySettingChanged(VERBOSITY_KEY)
}

export function setVerbosityLevel(level: VerbosityLevel, enabled: boolean): Verbosity {
  const next = { ...readVerbosity(), [level]: enabled }
  saveVerbosity(next)
  return next
}

export function subscribeVerbosity(listener: () => void): () => void {
  listeners.add(listener)

  const onStorage = (event: StorageEvent) => {
    if (event.key !== VERBOSITY_KEY) return
    cached = null
    readVerbosity()
    listener()
  }
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
