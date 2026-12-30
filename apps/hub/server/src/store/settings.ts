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
const YOLO_SETTING = 'yolo.enabled'
const THREAD_RESUME_SETTING = 'threads.resumeInterrupted'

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
  | typeof YOLO_SETTING
  | typeof THREAD_RESUME_SETTING

type FeatureSettings = Record<FeatureName, boolean>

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
  YOLO_SETTING,
  THREAD_RESUME_SETTING,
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

  /** Approve every permission request; anything but a stored `true` reads as off. */
  getYolo(): boolean {
    return this.readOptionalValue(YOLO_SETTING) === true
  }

  setYolo(enabled: boolean): void {
    assertBoolean(enabled, YOLO_SETTING)
    this.writeValue(YOLO_SETTING, enabled)
  }

  /** Whether the hub resumes threads cut off by an outage; missing reads as off. */
  getThreadResume(): boolean {
    return this.readOptionalValue(THREAD_RESUME_SETTING) === true
  }

  setThreadResume(enabled: boolean): void {
    assertBoolean(enabled, THREAD_RESUME_SETTING)
    this.writeValue(THREAD_RESUME_SETTING, enabled)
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

  /** Optional settings fall back to their defaults instead of failing the panel. */
  private readOptionalValue(key: SettingKey): unknown {
    const row = this.selectStatement.get(key) as { value?: unknown } | undefined
    if (!row || typeof row.value !== 'string') return undefined
    try {
      return JSON.parse(row.value)
    } catch {
      return undefined
    }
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

function assertInteger(value: unknown, key: SettingKey, min: number): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new Error(`The Clara setting "${key}" must be an integer of at least ${min}`)
  }
}
