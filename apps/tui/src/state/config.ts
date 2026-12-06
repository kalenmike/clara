import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { ClaraModelRef } from '@clara/sdk'
import type { TuiConfig } from '../types.ts'
import { normalizeSpaceIDs } from './selection.ts'

export const CONFIG_VERSION = 2 as const
export const PROMPT_HISTORY_LIMIT = 50

export function defaultConfig(): TuiConfig {
  return {
    version: CONFIG_VERSION,
    spaceIDs: [],
    lastProjectBySpace: {},
    lastLocationBySpace: {},
    lastThreadBySpace: {},
    lastAgentByHarness: {},
    lastModelByHarness: {},
    promptHistory: [],
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringRecord(value: unknown): Record<string, string> {
  const result: Record<string, string> = {}
  if (!isRecord(value)) return result
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string' && entry.length > 0) result[key] = entry
  }
  return result
}

function modelRef(value: unknown): ClaraModelRef | undefined {
  if (!isRecord(value)) return undefined
  const id = value.id
  const providerID = value.providerID
  if (typeof id !== 'string' || id.length === 0) return undefined
  if (typeof providerID !== 'string' || providerID.length === 0) return undefined
  const ref: ClaraModelRef = { id, providerID }
  if (typeof value.variant === 'string' && value.variant.length > 0) ref.variant = value.variant
  return ref
}

function modelRecord(value: unknown): Record<string, ClaraModelRef> {
  const result: Record<string, ClaraModelRef> = {}
  if (!isRecord(value)) return result
  for (const [key, entry] of Object.entries(value)) {
    const ref = modelRef(entry)
    if (ref) result[key] = ref
  }
  return result
}

function promptHistory(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const unique: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || item.length === 0) continue
    if (seen.has(item)) continue
    seen.add(item)
    unique.push(item)
  }
  return unique.slice(-PROMPT_HISTORY_LIMIT)
}

/**
 * Read persisted settings defensively. Corrupt, partial, or older files fall
 * back to defaults field by field so one bad key never discards the rest.
 */
export function normalizeConfig(value: unknown): TuiConfig {
  if (!isRecord(value)) return defaultConfig()

  const activeSpaceID =
    typeof value.activeSpaceID === 'string' && value.activeSpaceID.length > 0
      ? value.activeSpaceID
      : undefined

  // Older files keyed threads by adapter session ID. Those IDs no longer
  // resolve, so drop only the thread selections and keep every other setting.
  const lastThreadBySpace =
    value.version === CONFIG_VERSION ? stringRecord(value.lastThreadBySpace) : {}

  return {
    version: CONFIG_VERSION,
    spaceIDs: normalizeSpaceIDs(value.spaceIDs),
    ...(activeSpaceID ? { activeSpaceID } : {}),
    lastProjectBySpace: stringRecord(value.lastProjectBySpace),
    lastLocationBySpace: stringRecord(value.lastLocationBySpace),
    lastThreadBySpace,
    lastAgentByHarness: stringRecord(value.lastAgentByHarness),
    lastModelByHarness: modelRecord(value.lastModelByHarness),
    promptHistory: promptHistory(value.promptHistory),
  }
}

/**
 * `CLARA_TUI_CONFIG` wins, then a Windows per-user app data directory, then
 * `XDG_STATE_HOME`, then the XDG fallback under the home directory.
 */
export function configPath(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.CLARA_TUI_CONFIG?.trim()
  if (override) return override

  if (process.platform === 'win32') {
    const localAppData = env.LOCALAPPDATA?.trim()
    if (localAppData) return join(localAppData, 'clara', 'tui.json')
  }

  const xdgStateHome = env.XDG_STATE_HOME?.trim()
  if (xdgStateHome) return join(xdgStateHome, 'clara', 'tui.json')

  return join(homedir(), '.local', 'state', 'clara', 'tui.json')
}

/**
 * Read the config file, never throwing. A missing, unreadable, or malformed
 * file simply yields defaults so startup can continue.
 */
export function loadConfig(path: string = configPath()): TuiConfig {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch {
    return defaultConfig()
  }

  try {
    return normalizeConfig(JSON.parse(raw) as unknown)
  } catch {
    return defaultConfig()
  }
}

function describeError(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function tryChmod(path: string, mode: number, warnings: string[]): void {
  try {
    chmodSync(path, mode)
  } catch (cause) {
    warnings.push(`Could not restrict permissions on ${path}: ${describeError(cause)}`)
  }
}

/**
 * Write the config atomically: a private temp file in the same directory is
 * renamed over the target, so a crash never leaves a half-written file. The
 * directory is kept at 0700 and the file at 0600. Permission failures are
 * reported as warnings; a real write or rename failure still throws.
 */
export function saveConfig(config: TuiConfig, path: string = configPath()): string[] {
  const warnings: string[] = []
  const directory = dirname(path)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  tryChmod(directory, 0o700, warnings)

  const temp = `${path}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`
  try {
    writeFileSync(temp, `${JSON.stringify(normalizeConfig(config), null, 2)}\n`, { mode: 0o600 })
    tryChmod(temp, 0o600, warnings)
    renameSync(temp, path)
  } catch (cause) {
    try {
      rmSync(temp, { force: true })
    } catch {
      // Keep the original write failure; a leftover temp file is harmless.
    }
    throw cause
  }

  tryChmod(path, 0o600, warnings)
  return warnings
}

export function setLastProject(config: TuiConfig, spaceID: string, projectID: string): TuiConfig {
  return {
    ...config,
    lastProjectBySpace: { ...config.lastProjectBySpace, [spaceID]: projectID },
  }
}

export function setLastLocation(config: TuiConfig, spaceID: string, locationID: string): TuiConfig {
  return {
    ...config,
    lastLocationBySpace: { ...config.lastLocationBySpace, [spaceID]: locationID },
  }
}

export function setLastThread(config: TuiConfig, spaceID: string, threadID: string): TuiConfig {
  return {
    ...config,
    lastThreadBySpace: { ...config.lastThreadBySpace, [spaceID]: threadID },
  }
}

export function setLastAgent(config: TuiConfig, harnessID: string, agent: string): TuiConfig {
  return {
    ...config,
    lastAgentByHarness: { ...config.lastAgentByHarness, [harnessID]: agent },
  }
}

export function setLastModel(
  config: TuiConfig,
  harnessID: string,
  model: ClaraModelRef
): TuiConfig {
  return {
    ...config,
    lastModelByHarness: { ...config.lastModelByHarness, [harnessID]: model },
  }
}

/**
 * Add a submitted prompt to the recall history. Repeating a prompt moves it to
 * the end instead of storing a duplicate, and only the last fifty survive.
 * Returns the updated array so a caller can place it on a fresh config.
 */
export function rememberPrompt(config: TuiConfig, text: string): string[] {
  const trimmed = text.trim()
  if (!trimmed) return [...config.promptHistory]
  const history = config.promptHistory.filter((entry) => entry !== trimmed)
  history.push(trimmed)
  return history.slice(-PROMPT_HISTORY_LIMIT)
}
