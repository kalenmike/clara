import type { ClaraThreadMode } from '@clara/api-contract'
import { AGENT_DEFAULT_KEY, type DefaultAgentSettings } from './default-agent'

export type DefaultModeChoice = 'default' | 'plan' | 'act' | 'last'

export type DefaultModeState = {
  version: 1
  choice: DefaultModeChoice
}

type LastModeState = {
  version: 1
  harnesses: Record<string, ClaraThreadMode>
}

export const DEFAULT_MODE_KEY = 'clara.defaultMode'
export const LAST_MODE_KEY = 'clara.lastMode'
export const DEFAULT_MODE_STATE: DefaultModeState = { version: 1, choice: 'last' }

let cachedDefault: DefaultModeState | null = null
let cachedLast: LastModeState | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function subscribeDefaultMode(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key !== DEFAULT_MODE_KEY && event.key !== LAST_MODE_KEY) return
    cachedDefault = null
    cachedLast = null
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

function normalizeChoice(value: unknown): DefaultModeChoice {
  return value === 'default' || value === 'plan' || value === 'act' || value === 'last'
    ? value
    : 'last'
}

/** Migrate the old per-harness default agent to one default mode. */
function migrateLegacyDefault(): DefaultModeState {
  try {
    const raw = window.localStorage.getItem(AGENT_DEFAULT_KEY)
    if (!raw) return { ...DEFAULT_MODE_STATE }
    const parsed = JSON.parse(raw) as {
      version?: unknown
      harnesses?: Record<string, DefaultAgentSettings>
    }
    if (parsed.version !== 2 || !parsed.harnesses) return { ...DEFAULT_MODE_STATE }
    const fixed = Object.entries(parsed.harnesses)
      .filter(([, settings]) => settings.mode === 'fixed' && settings.agent)
      .map(([harnessID, settings]) => ({ harnessID, agent: settings.agent as string }))
    if (fixed.length === 0) return { ...DEFAULT_MODE_STATE }

    const last = readLastModeState()
    for (const item of fixed) {
      last.harnesses[item.harnessID] = {
        kind: item.agent === 'plan' ? 'plan' : item.agent === 'build' ? 'act' : 'custom',
        label: item.agent === 'plan' ? 'Plan' : item.agent === 'build' ? 'Act' : item.agent,
        optionID: item.agent,
        planAvailable: true,
      }
    }
    saveLastModeState(last)

    const distinct = new Set(fixed.map((item) => item.agent))
    if (distinct.size === 1) {
      const only = fixed[0]?.agent
      if (only === 'plan') return { version: 1, choice: 'plan' }
      if (only === 'build') return { version: 1, choice: 'act' }
    }
    return { version: 1, choice: 'last' }
  } catch {
    return { ...DEFAULT_MODE_STATE }
  }
}

function readDefaultState(): DefaultModeState {
  if (cachedDefault) return cachedDefault
  try {
    const raw = window.localStorage.getItem(DEFAULT_MODE_KEY)
    if (!raw) {
      cachedDefault = migrateLegacyDefault()
      try {
        window.localStorage.setItem(DEFAULT_MODE_KEY, JSON.stringify(cachedDefault))
      } catch {
        // Storage can be unavailable; keep the in-memory choice.
      }
      return cachedDefault
    }
    const parsed = JSON.parse(raw) as { version?: unknown; choice?: unknown }
    cachedDefault =
      parsed.version === 1
        ? { version: 1, choice: normalizeChoice(parsed.choice) }
        : { ...DEFAULT_MODE_STATE }
  } catch {
    cachedDefault = { ...DEFAULT_MODE_STATE }
  }
  return cachedDefault
}

function readLastModeState(): LastModeState {
  if (cachedLast) return cachedLast
  try {
    const raw = window.localStorage.getItem(LAST_MODE_KEY)
    const parsed = raw ? (JSON.parse(raw) as { version?: unknown; harnesses?: unknown }) : null
    cachedLast =
      parsed?.version === 1 &&
      parsed.harnesses &&
      typeof parsed.harnesses === 'object' &&
      !Array.isArray(parsed.harnesses)
        ? { version: 1, harnesses: parsed.harnesses as Record<string, ClaraThreadMode> }
        : { version: 1, harnesses: {} }
  } catch {
    cachedLast = { version: 1, harnesses: {} }
  }
  return cachedLast
}

function saveLastModeState(state: LastModeState): void {
  cachedLast = state
  try {
    window.localStorage.setItem(LAST_MODE_KEY, JSON.stringify(state))
  } catch {
    // Keep the in-memory choice.
  }
}

export function readDefaultMode(): DefaultModeState {
  return readDefaultState()
}

export function saveDefaultMode(choice: DefaultModeChoice): void {
  cachedDefault = { version: 1, choice }
  try {
    window.localStorage.setItem(DEFAULT_MODE_KEY, JSON.stringify(cachedDefault))
  } catch {
    // Keep the in-memory choice.
  }
  emit()
}

export function readLastMode(harnessID: string | undefined): ClaraThreadMode | undefined {
  if (!harnessID) return undefined
  return readLastModeState().harnesses[harnessID]
}

export function saveLastMode(harnessID: string | undefined, mode: ClaraThreadMode): void {
  if (!harnessID) return
  const current = readLastModeState()
  if (current.harnesses[harnessID] === mode) return
  saveLastModeState({
    version: 1,
    harnesses: { ...current.harnesses, [harnessID]: mode },
  })
  emit()
}

/**
 * New threads request a mode explicitly only when the preference asks for one.
 * Custom last-used modes send their option id; the adapter falls back to Plan
 * when that option no longer exists, then Act when the harness cannot plan.
 */
export function resolveDefaultModeRequest(harnessID: string | undefined): {
  mode?: 'plan' | 'act'
  modeID?: string
} {
  const choice = readDefaultMode().choice
  if (choice === 'default') return {}
  if (choice === 'plan') return { mode: 'plan' }
  if (choice === 'act') return { mode: 'act' }
  const last = readLastMode(harnessID)
  if (last?.kind === 'plan') return { mode: 'plan' }
  if (last?.kind === 'act') return { mode: 'act' }
  if (last?.optionID) return { modeID: last.optionID }
  return { mode: 'plan' }
}

/** Read the state for settings sync, and replace it wholesale on pull. */
export function readDefaultModeState(): unknown {
  return readDefaultMode()
}

export function saveDefaultModeState(value: unknown): void {
  if (!value || typeof value !== 'object') return
  const record = value as { version?: unknown; choice?: unknown }
  if (record.version !== 1) return
  saveDefaultMode(normalizeChoice(record.choice))
}

export function readLastModeStateValue(): unknown {
  return readLastModeState()
}

export function saveLastModeStateValue(value: unknown): void {
  if (!value || typeof value !== 'object') return
  const record = value as { version?: unknown; harnesses?: unknown }
  if (
    record.version !== 1 ||
    !record.harnesses ||
    typeof record.harnesses !== 'object' ||
    Array.isArray(record.harnesses)
  ) {
    return
  }
  saveLastModeState({
    version: 1,
    harnesses: record.harnesses as Record<string, ClaraThreadMode>,
  })
  emit()
}
