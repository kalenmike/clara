import {
  DEFAULT_SNOOZE_DURATION_MS,
  MAX_SYNC_INTERVAL_MS,
  MIN_SYNC_INTERVAL_MS,
  isSnoozeDurationMs,
  isSyncIntervalMs,
} from '@clara/shared-types'
import type { SqliteStatement } from '@clara/sqlite'
import type { ClaraDatabase } from './database.ts'

const FEATURE_SETTINGS = {
  opencode: 'features.opencode',
  local: 'features.local',
  relay: 'features.relay',
  push: 'features.push',
} as const

const AGENT_STOPPED_SETTING = 'agent.stopped'
const MONITORING_SETTING = 'monitoring.enabled'
const SYNC_ENABLED_SETTING = 'sync.enabled'
const SYNC_INTERVAL_SETTING = 'sync.intervalMs'
const ORCHESTRATION_SETTING = 'orchestration.enabled'
const HISTORY_ENABLED_SETTING = 'history.enabled'
const HISTORY_ARCHIVE_SEAL_DAYS_SETTING = 'history.archiveSealDays'
const HISTORY_RETENTION_DAYS_SETTING = 'history.retentionDays'
const SNOOZE_DURATION_SETTING = 'snooze.durationMs'

const CASES_ENABLED_SETTING = 'cases.enabled'
const CASES_TARGET_SETTING = 'cases.target'
const CASES_ADAPTER_SETTING = 'cases.adapterId'
const CASES_PROVIDER_SETTING = 'cases.provider'
const CASES_MODEL_SETTING = 'cases.model'
const CASES_USER_TURN_THRESHOLD_SETTING = 'cases.userTurnThreshold'
const CASES_ASSISTANT_INTERVAL_SETTING = 'cases.assistantMessageInterval'
const CASES_MIN_SUMMARY_INTERVAL_SETTING = 'cases.minSummaryIntervalMs'

export type FeatureName = keyof typeof FEATURE_SETTINGS

export type SettingKey =
  | (typeof FEATURE_SETTINGS)[FeatureName]
  | typeof AGENT_STOPPED_SETTING
  | typeof MONITORING_SETTING
  | typeof SYNC_ENABLED_SETTING
  | typeof SYNC_INTERVAL_SETTING
  | typeof ORCHESTRATION_SETTING
  | typeof HISTORY_ENABLED_SETTING
  | typeof HISTORY_ARCHIVE_SEAL_DAYS_SETTING
  | typeof HISTORY_RETENTION_DAYS_SETTING
  | typeof SNOOZE_DURATION_SETTING
  | typeof CASES_ENABLED_SETTING
  | typeof CASES_TARGET_SETTING
  | typeof CASES_ADAPTER_SETTING
  | typeof CASES_PROVIDER_SETTING
  | typeof CASES_MODEL_SETTING
  | typeof CASES_USER_TURN_THRESHOLD_SETTING
  | typeof CASES_ASSISTANT_INTERVAL_SETTING
  | typeof CASES_MIN_SUMMARY_INTERVAL_SETTING

type FeatureSettings = Record<FeatureName, boolean>

/** How Case summarization chooses its model. */
export type CasesTarget = 'thread' | 'fixed'

export type CasesSettings = {
  enabled: boolean
  target: CasesTarget
  /** Adapter identity when `target` is `fixed`. */
  adapterId: string
  provider: string
  model: string
  userTurnThreshold: number
  assistantMessageInterval: number
  minSummaryIntervalMs: number
}

export const DEFAULT_CASES_SETTINGS: CasesSettings = {
  enabled: false,
  target: 'thread',
  adapterId: '',
  provider: '',
  model: '',
  userTurnThreshold: 3,
  assistantMessageInterval: 10,
  minSummaryIntervalMs: 120_000,
}

export type SyncSettings = {
  enabled: boolean
  intervalMs: number
}

/** Scheduled maintenance policy for saved retained history. */
export type HistoryPolicy = {
  /** Days a thread stays archived before its active segment is sealed; 0 disables. */
  archiveSealDays: number
  /** Days saved history is kept before removal; 0 disables. */
  retentionDays: number
}

export const DEFAULT_HISTORY_POLICY: HistoryPolicy = {
  archiveSealDays: 30,
  retentionDays: 0,
}

export type AgentSettings = {
  features: FeatureSettings
  stopped: boolean
  /** The panel traffic meter records nothing while this is false. */
  monitoring: boolean
  sync: SyncSettings
  /** Keeps a local Clara orchestration service running. */
  orchestration: boolean
  /** Captures settled thread transcripts into the hub's append-only log. */
  history: boolean
  /** Optional hub-owned Cases and their summarizer target. */
  cases: CasesSettings
}

export const FEATURE_NAMES = Object.keys(FEATURE_SETTINGS) as FeatureName[]

const SETTING_KEYS = new Set<string>([
  ...Object.values(FEATURE_SETTINGS),
  AGENT_STOPPED_SETTING,
  MONITORING_SETTING,
  SYNC_ENABLED_SETTING,
  SYNC_INTERVAL_SETTING,
  ORCHESTRATION_SETTING,
  HISTORY_ENABLED_SETTING,
  HISTORY_ARCHIVE_SEAL_DAYS_SETTING,
  HISTORY_RETENTION_DAYS_SETTING,
  SNOOZE_DURATION_SETTING,
  CASES_ENABLED_SETTING,
  CASES_TARGET_SETTING,
  CASES_ADAPTER_SETTING,
  CASES_PROVIDER_SETTING,
  CASES_MODEL_SETTING,
  CASES_USER_TURN_THRESHOLD_SETTING,
  CASES_ASSISTANT_INTERVAL_SETTING,
  CASES_MIN_SUMMARY_INTERVAL_SETTING,
])

/**
 * Booleans and one interval are the only values in this table. Harness
 * credentials live in the separate encrypted harness tables; device keys,
 * relay tokens, and push endpoints keep their existing file or environment
 * storage.
 */
export class SettingsStore {
  private readonly db: ClaraDatabase
  private readonly selectStatement: SqliteStatement
  private readonly upsertStatement: SqliteStatement

  constructor(db: ClaraDatabase) {
    this.db = db
    this.selectStatement = db.prepare('SELECT value FROM settings WHERE key = ?')
    this.upsertStatement = db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
  }

  get(): AgentSettings {
    const features = {} as FeatureSettings
    for (const feature of FEATURE_NAMES) {
      features[feature] = this.readBoolean(FEATURE_SETTINGS[feature])
    }
    return {
      features,
      stopped: this.readBoolean(AGENT_STOPPED_SETTING),
      monitoring: this.readBoolean(MONITORING_SETTING),
      sync: this.getSync(),
      orchestration: this.readBoolean(ORCHESTRATION_SETTING),
      history: this.getHistoryEnabled(),
      cases: this.getCases(),
    }
  }

  getFeature(feature: FeatureName): boolean {
    return this.readBoolean(FEATURE_SETTINGS[feature])
  }

  getStopped(): boolean {
    return this.readBoolean(AGENT_STOPPED_SETTING)
  }

  getMonitoring(): boolean {
    return this.readBoolean(MONITORING_SETTING)
  }

  getOrchestration(): boolean {
    return this.readBoolean(ORCHESTRATION_SETTING)
  }

  getHistoryEnabled(): boolean {
    return this.readBoolean(HISTORY_ENABLED_SETTING)
  }

  /**
   * Optional maintenance settings fall back to their defaults so a database
   * that predates them still opens the panel safely.
   */
  getHistoryPolicy(): HistoryPolicy {
    return {
      archiveSealDays: this.readOptionalInteger(
        HISTORY_ARCHIVE_SEAL_DAYS_SETTING,
        DEFAULT_HISTORY_POLICY.archiveSealDays,
        0
      ),
      retentionDays: this.readOptionalInteger(
        HISTORY_RETENTION_DAYS_SETTING,
        DEFAULT_HISTORY_POLICY.retentionDays,
        0
      ),
    }
  }

  setHistoryPolicy(patch: Partial<HistoryPolicy>): AgentSettings {
    const current = this.getHistoryPolicy()
    const next: HistoryPolicy = {
      archiveSealDays: patch.archiveSealDays ?? current.archiveSealDays,
      retentionDays: patch.retentionDays ?? current.retentionDays,
    }
    assertInteger(next.archiveSealDays, HISTORY_ARCHIVE_SEAL_DAYS_SETTING, 0)
    assertInteger(next.retentionDays, HISTORY_RETENTION_DAYS_SETTING, 0)
    this.writeValue(HISTORY_ARCHIVE_SEAL_DAYS_SETTING, next.archiveSealDays)
    this.writeValue(HISTORY_RETENTION_DAYS_SETTING, next.retentionDays)
    return this.get()
  }

  setHistoryArchiveSealDays(days: number): AgentSettings {
    return this.setHistoryPolicy({ archiveSealDays: days })
  }

  setHistoryRetentionDays(days: number): AgentSettings {
    return this.setHistoryPolicy({ retentionDays: days })
  }

  /** How long a snoozed thread stays snoozed; missing or invalid reads as the default. */
  getSnoozeDuration(): number {
    const value = this.readOptionalValue(SNOOZE_DURATION_SETTING)
    return isSnoozeDurationMs(value) ? value : DEFAULT_SNOOZE_DURATION_MS
  }

  setSnoozeDuration(durationMs: number): void {
    if (!isSnoozeDurationMs(durationMs)) {
      throw new Error(
        `The Clara setting "${SNOOZE_DURATION_SETTING}" must be an offered snooze duration`
      )
    }
    this.writeValue(SNOOZE_DURATION_SETTING, durationMs)
  }

  /**
   * Case settings are optional and additive. A database that predates them, or
   * a value an older build could not parse, reads as the safe default instead
   * of wedging the panel or the Case tracker.
   */
  getCases(): CasesSettings {
    return {
      enabled: this.readCasesBoolean(CASES_ENABLED_SETTING, DEFAULT_CASES_SETTINGS.enabled),
      target: this.readCasesTarget(),
      adapterId: this.readCasesString(CASES_ADAPTER_SETTING, DEFAULT_CASES_SETTINGS.adapterId),
      provider: this.readCasesString(CASES_PROVIDER_SETTING, DEFAULT_CASES_SETTINGS.provider),
      model: this.readCasesString(CASES_MODEL_SETTING, DEFAULT_CASES_SETTINGS.model),
      userTurnThreshold: this.readCasesInteger(
        CASES_USER_TURN_THRESHOLD_SETTING,
        DEFAULT_CASES_SETTINGS.userTurnThreshold,
        1
      ),
      assistantMessageInterval: this.readCasesInteger(
        CASES_ASSISTANT_INTERVAL_SETTING,
        DEFAULT_CASES_SETTINGS.assistantMessageInterval,
        1
      ),
      minSummaryIntervalMs: this.readCasesInteger(
        CASES_MIN_SUMMARY_INTERVAL_SETTING,
        DEFAULT_CASES_SETTINGS.minSummaryIntervalMs,
        0
      ),
    }
  }

  setCases(settings: CasesSettings): AgentSettings {
    assertBoolean(settings.enabled, CASES_ENABLED_SETTING)
    assertCasesTarget(settings.target)
    assertString(settings.adapterId, CASES_ADAPTER_SETTING)
    assertString(settings.provider, CASES_PROVIDER_SETTING)
    assertString(settings.model, CASES_MODEL_SETTING)
    assertInteger(settings.userTurnThreshold, CASES_USER_TURN_THRESHOLD_SETTING, 1)
    assertInteger(settings.assistantMessageInterval, CASES_ASSISTANT_INTERVAL_SETTING, 1)
    assertInteger(settings.minSummaryIntervalMs, CASES_MIN_SUMMARY_INTERVAL_SETTING, 0)

    this.writeValue(CASES_ENABLED_SETTING, settings.enabled)
    this.writeValue(CASES_TARGET_SETTING, settings.target)
    this.writeValue(CASES_ADAPTER_SETTING, settings.adapterId)
    this.writeValue(CASES_PROVIDER_SETTING, settings.provider)
    this.writeValue(CASES_MODEL_SETTING, settings.model)
    this.writeValue(CASES_USER_TURN_THRESHOLD_SETTING, settings.userTurnThreshold)
    this.writeValue(CASES_ASSISTANT_INTERVAL_SETTING, settings.assistantMessageInterval)
    this.writeValue(CASES_MIN_SUMMARY_INTERVAL_SETTING, settings.minSummaryIntervalMs)
    return this.get()
  }

  updateCases(patch: Partial<CasesSettings>): AgentSettings {
    const current = this.getCases()
    return this.setCases({
      enabled: patch.enabled ?? current.enabled,
      target: patch.target ?? current.target,
      adapterId: patch.adapterId ?? current.adapterId,
      provider: patch.provider ?? current.provider,
      model: patch.model ?? current.model,
      userTurnThreshold: patch.userTurnThreshold ?? current.userTurnThreshold,
      assistantMessageInterval: patch.assistantMessageInterval ?? current.assistantMessageInterval,
      minSummaryIntervalMs: patch.minSummaryIntervalMs ?? current.minSummaryIntervalMs,
    })
  }

  getSync(): SyncSettings {
    return {
      enabled: this.readBoolean(SYNC_ENABLED_SETTING),
      intervalMs: this.readSyncInterval(),
    }
  }

  getSyncEnabled(): boolean {
    return this.readBoolean(SYNC_ENABLED_SETTING)
  }

  getSyncInterval(): number {
    return this.readSyncInterval()
  }

  setFeature(feature: FeatureName, enabled: boolean): AgentSettings {
    this.assertFeature(feature)
    assertBoolean(enabled, FEATURE_SETTINGS[feature])
    this.writeValue(FEATURE_SETTINGS[feature], enabled)
    return this.get()
  }

  setStopped(stopped: boolean): AgentSettings {
    assertBoolean(stopped, AGENT_STOPPED_SETTING)
    this.writeValue(AGENT_STOPPED_SETTING, stopped)
    return this.get()
  }

  setMonitoring(enabled: boolean): AgentSettings {
    assertBoolean(enabled, MONITORING_SETTING)
    this.writeValue(MONITORING_SETTING, enabled)
    return this.get()
  }

  setOrchestration(enabled: boolean): AgentSettings {
    assertBoolean(enabled, ORCHESTRATION_SETTING)
    this.writeValue(ORCHESTRATION_SETTING, enabled)
    return this.get()
  }

  setHistoryEnabled(enabled: boolean): AgentSettings {
    assertBoolean(enabled, HISTORY_ENABLED_SETTING)
    this.writeValue(HISTORY_ENABLED_SETTING, enabled)
    return this.get()
  }

  setSync(settings: SyncSettings): AgentSettings {
    assertBoolean(settings.enabled, SYNC_ENABLED_SETTING)
    assertSyncInterval(settings.intervalMs)
    this.writeValue(SYNC_ENABLED_SETTING, settings.enabled)
    this.writeValue(SYNC_INTERVAL_SETTING, settings.intervalMs)
    return this.get()
  }

  private readSyncInterval(): number {
    const parsed = this.readValue(SYNC_INTERVAL_SETTING)
    if (typeof parsed !== 'number' || !isSyncIntervalMs(parsed)) {
      throw new Error(
        `The Clara setting "${SYNC_INTERVAL_SETTING}" in ${this.db.name} must be an integer between ${MIN_SYNC_INTERVAL_MS} and ${MAX_SYNC_INTERVAL_MS} milliseconds`
      )
    }
    return parsed
  }

  /** Cases settings fall back to their defaults instead of failing the panel. */
  private readOptionalValue(key: SettingKey): unknown {
    const row = this.selectStatement.get(key) as { value?: unknown } | undefined
    if (!row || typeof row.value !== 'string') return undefined
    try {
      return JSON.parse(row.value)
    } catch {
      return undefined
    }
  }

  private readCasesBoolean(key: SettingKey, fallback: boolean): boolean {
    const value = this.readOptionalValue(key)
    return typeof value === 'boolean' ? value : fallback
  }

  private readCasesString(key: SettingKey, fallback: string): string {
    const value = this.readOptionalValue(key)
    return typeof value === 'string' ? value : fallback
  }

  private readCasesTarget(): CasesTarget {
    const value = this.readOptionalValue(CASES_TARGET_SETTING)
    return value === 'thread' || value === 'fixed' ? value : DEFAULT_CASES_SETTINGS.target
  }

  private readCasesInteger(key: SettingKey, fallback: number, min: number): number {
    const value = this.readOptionalValue(key)
    return typeof value === 'number' && Number.isInteger(value) && value >= min ? value : fallback
  }

  private readOptionalInteger(key: SettingKey, fallback: number, min: number): number {
    const value = this.readOptionalValue(key)
    return typeof value === 'number' &&
      Number.isFinite(value) &&
      Number.isInteger(value) &&
      value >= min
      ? value
      : fallback
  }

  private readBoolean(key: SettingKey): boolean {
    const parsed = this.readValue(key)
    if (typeof parsed !== 'boolean') {
      throw new Error(`The Clara setting "${key}" in ${this.db.name} must be a boolean`)
    }
    return parsed
  }

  private readValue(key: SettingKey): unknown {
    const row = this.selectStatement.get(key) as { value?: unknown } | undefined
    if (!row) {
      throw new Error(`The Clara setting "${key}" is missing from ${this.db.name}`)
    }
    if (typeof row.value !== 'string') {
      throw new Error(`The Clara setting "${key}" in ${this.db.name} is not a JSON value`)
    }

    try {
      return JSON.parse(row.value)
    } catch (cause) {
      throw new Error(`The Clara setting "${key}" in ${this.db.name} is not valid JSON`, {
        cause,
      })
    }
  }

  private writeValue(key: SettingKey, value: unknown): void {
    if (!SETTING_KEYS.has(key)) throw new Error(`Unknown Clara setting "${key}"`)
    this.upsertStatement.run(key, JSON.stringify(value), Date.now())
  }

  private assertFeature(feature: string): asserts feature is FeatureName {
    if (!(feature in FEATURE_SETTINGS)) {
      throw new Error(`Unknown Clara feature "${feature}"`)
    }
  }
}

function assertBoolean(value: unknown, key: SettingKey): asserts value is boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`The Clara setting "${key}" must be a boolean`)
  }
}

function assertSyncInterval(value: number): void {
  if (!isSyncIntervalMs(value)) {
    throw new Error(
      `The Clara setting "${SYNC_INTERVAL_SETTING}" must be an integer between ${MIN_SYNC_INTERVAL_MS} and ${MAX_SYNC_INTERVAL_MS} milliseconds`
    )
  }
}

function assertCasesTarget(value: unknown): asserts value is CasesTarget {
  if (value !== 'thread' && value !== 'fixed') {
    throw new Error(`The Clara setting "${CASES_TARGET_SETTING}" must be "thread" or "fixed"`)
  }
}

function assertString(value: unknown, key: SettingKey): asserts value is string {
  if (typeof value !== 'string') {
    throw new Error(`The Clara setting "${key}" must be a string`)
  }
}

function assertInteger(value: unknown, key: SettingKey, min: number): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new Error(`The Clara setting "${key}" must be an integer of at least ${min}`)
  }
}
