/**
 * Shared registry source administration.
 *
 * The CLI (local fallback) and the hub (panel and API) both manage the same
 * `config.json` and observe the same source health. This module owns source
 * validation, config mutation, `RegistrySet` lifecycle, and the domain view of
 * a source. Hub-specific panel/API shapes are mapped by the caller so this
 * package never depends on the hub contracts.
 */

import { mkdirSync } from 'node:fs'
import { RegistryConfigStore } from './config-store.ts'
import { type RegistryConfig, type RegistrySource, type RegistrySourceConfig } from './config.ts'
import { releasePublicKey } from './release-key.ts'
import { detectPlatformTarget } from './platform.ts'
import { RegistrySet, type RegistrySetOptions } from './resolver.ts'
import type { RegistrySourceCounts, RegistrySourceHealth, RegistrySourceStatus } from './client.ts'
import { REGISTRY_SOURCE_ID_PATTERN } from './types.ts'
import { normalizeRegistryBaseUrl } from './url.ts'
import { isValidPublicKey } from './verify.ts'

const DEFAULT_STATUS_CACHE_MS = 5 * 60_000
const STATUS_REUSE_MS = 1_000
const MAX_PUBLIC_KEY_LENGTH = 8_192

/** The source view status, including configured-but-inactive states. */
export type RegistrySourceAdminStatus = RegistrySourceStatus | 'disabled' | 'unchecked'

export type RegistrySourceAdminCounts = RegistrySourceCounts

/** One configured registry source with its last observed domain health. */
export type RegistrySourceView = {
  id: string
  url: string
  priority: number
  trusted: boolean
  enabled: boolean
  publicKeyConfigured: boolean
  status: RegistrySourceAdminStatus
  checkedAt?: string
  signed?: boolean
  verified?: boolean
  fromCache?: boolean
  stale?: boolean
  counts?: RegistrySourceAdminCounts
  errors: string[]
}

/** The configured source list with the last observed domain health. */
export type RegistrySourcesView = {
  /** Absolute path of `config.json`. */
  path: string
  checkedAt: string
  sources: RegistrySourceView[]
  /** A config read error; the previously loaded config may still be used. */
  error?: string
}

export type RegistrySourceCreateInput = {
  id: string
  url: string
  priority?: number
  trusted?: boolean
  enabled?: boolean
  /** `null` clears a stored key. */
  publicKey?: string | null
}

export type RegistrySourceUpdateInput = {
  url?: string
  priority?: number
  trusted?: boolean
  enabled?: boolean
  /** `null` clears a stored key. */
  publicKey?: string | null
}

/** A source administration error a caller can map to its transport error. */
export class RegistryAdminError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'RegistryAdminError'
    this.status = status
    this.code = code
  }
}

/** The current RegistrySet and effective sources for one config revision. */
export type RegistryAdminSession = {
  revision: string
  config: RegistryConfig
  sources: RegistrySource[]
  set: RegistrySet
  error?: string
}

export type RegistrySourceAdminOptions = {
  /** Absolute path to `config.json`. */
  path: string
  env?: NodeJS.ProcessEnv
  /** Share an existing cached config store, for a hub that owns one. */
  store?: RegistryConfigStore
  /** Registry cache directory passed to the source clients. */
  cacheDir?: string
  fetchImpl?: typeof fetch
  now?: () => number
  target?: string
  log?: (message: string, detail?: unknown) => void
  /** Disk cache freshness for source documents. Defaults to five minutes. */
  cacheTtlMs?: number
  /** Allow a stale cache entry when a source is unreachable. Defaults to true. */
  allowStale?: boolean
  /** How long a non-forced status list is reused. Defaults to one second. */
  statusReuseMs?: number
}

export class RegistrySourceAdmin {
  private readonly store: RegistryConfigStore
  private readonly env?: NodeJS.ProcessEnv
  private readonly cacheDir?: string
  private readonly fetchImpl?: typeof fetch
  private readonly now: () => number
  private readonly target?: string
  private readonly log?: (message: string, detail?: unknown) => void
  private readonly cacheTtlMs: number
  private readonly allowStale: boolean
  private readonly statusReuseMs: number
  private state?: RegistryAdminSession
  private statusCache: RegistrySourceView[] = []
  private statusCheckedAt = 0

  constructor(options: RegistrySourceAdminOptions) {
    this.store =
      options.store ??
      new RegistryConfigStore({
        path: options.path,
        ...(options.env ? { env: options.env } : {}),
        ...(options.now ? { now: options.now } : {}),
      })
    this.env = options.env
    this.cacheDir = options.cacheDir
    this.fetchImpl = options.fetchImpl
    this.now = options.now ?? Date.now
    this.target = options.target ?? safeTarget()
    this.log = options.log
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_STATUS_CACHE_MS
    this.allowStale = options.allowStale ?? true
    this.statusReuseMs = options.statusReuseMs ?? STATUS_REUSE_MS
  }

  path(): string {
    return this.store.configPath()
  }

  /** All configured sources with their last observed health. */
  async sources(force = false): Promise<RegistrySourcesView> {
    const state = await this.session(force)
    const sources = await this.sourceStatuses(state, force)
    return {
      path: this.store.configPath(),
      checkedAt: new Date(this.now()).toISOString(),
      sources,
      ...(state.error ? { error: state.error } : {}),
    }
  }

  /** Check one configured source and return its observed health. */
  async checkSource(id: string, force = true): Promise<RegistrySourceView> {
    const result = await this.sources(force)
    const source = result.sources.find((entry) => entry.id === id)
    if (!source) {
      throw new RegistryAdminError(
        404,
        'registry_source_not_found',
        `No registry source named ${id}.`
      )
    }
    return source
  }

  async addSource(input: RegistrySourceCreateInput): Promise<RegistrySourcesView> {
    const id = validateSourceId(input.id)
    const current = this.store.read()
    if (current.config.registries[id]) {
      throw new RegistryAdminError(
        409,
        'registry_source_exists',
        `A registry source named ${id} already exists.`
      )
    }
    this.store.update((config) => {
      config.registries[id] = buildSource(input, {
        priority: id === 'dev' ? 1_000 : 100,
      })
    })
    this.invalidate()
    return this.sources(true)
  }

  async updateSource(id: string, input: RegistrySourceUpdateInput): Promise<RegistrySourcesView> {
    const sourceId = validateSourceId(id)
    const current = this.store.read()
    const existing = current.config.registries[sourceId]
    if (!existing) {
      throw new RegistryAdminError(
        404,
        'registry_source_not_found',
        `No registry source named ${sourceId}.`
      )
    }
    this.store.update((config) => {
      const next: RegistrySourceConfig = {
        url: input.url === undefined ? existing.url : normalizeSourceUrl(input.url),
        priority:
          input.priority === undefined ? existing.priority : validatePriority(input.priority),
        trusted: input.trusted === undefined ? existing.trusted : Boolean(input.trusted),
        enabled: input.enabled === undefined ? existing.enabled : Boolean(input.enabled),
      }
      if (input.publicKey === null) {
        // Clearing the key is explicit.
      } else if (input.publicKey !== undefined) {
        next.publicKey = validatePublicKey(input.publicKey)
      } else if (existing.publicKey !== undefined) {
        next.publicKey = existing.publicKey
      }
      config.registries[sourceId] = next
    })
    this.invalidate()
    return this.sources(true)
  }

  async deleteSource(id: string): Promise<RegistrySourcesView> {
    const sourceId = validateSourceId(id)
    const current = this.store.read()
    if (!current.config.registries[sourceId]) {
      throw new RegistryAdminError(
        404,
        'registry_source_not_found',
        `No registry source named ${sourceId}.`
      )
    }
    if (Object.keys(current.config.registries).length <= 1) {
      throw new RegistryAdminError(
        400,
        'registry_source_required',
        'Keep at least one registry source so adapter and theme installs still work.'
      )
    }
    this.store.update((config) => {
      delete config.registries[sourceId]
    })
    this.invalidate()
    return this.sources(true)
  }

  /** The RegistrySet for the current config, loaded or refreshed as requested. */
  async session(force = false): Promise<RegistryAdminSession> {
    const snapshot = this.store.read()
    const revision = `${snapshot.revision}:${snapshot.error ?? ''}`
    if (!this.state || this.state.revision !== revision) {
      this.state = this.buildState(snapshot, revision)
      this.statusCache = []
      this.statusCheckedAt = 0
    }
    if (force) await this.state.set.refresh()
    else await this.state.set.load()
    return this.state
  }

  /** Map source health for a session into the domain view. */
  async sourceStatuses(state: RegistryAdminSession, force = false): Promise<RegistrySourceView[]> {
    if (
      !force &&
      this.statusCache.length > 0 &&
      this.now() - this.statusCheckedAt < this.statusReuseMs
    ) {
      return this.statusCache
    }
    const health = new Map<string, RegistrySourceHealth>()
    try {
      for (const entry of await state.set.status()) health.set(entry.source, entry)
    } catch (cause) {
      this.log?.('could not read registry source status', cause)
    }
    this.statusCache = state.sources.map((source) => mapSource(source, health.get(source.id)))
    this.statusCheckedAt = this.now()
    return this.statusCache
  }

  private buildState(
    snapshot: ReturnType<RegistryConfigStore['read']>,
    revision: string
  ): RegistryAdminSession {
    this.ensureCacheDir()
    const sources = withOfficialKey(snapshot.sources, this.env, this.log)
    const setOptions: RegistrySetOptions = {
      sources,
      cacheTtlMs: this.cacheTtlMs,
      allowStale: this.allowStale,
      ...(this.cacheDir ? { cacheDir: this.cacheDir } : {}),
      ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}),
      now: this.now,
      ...(this.target ? { target: this.target } : {}),
    }
    return {
      revision,
      config: snapshot.config,
      sources,
      ...(snapshot.error ? { error: snapshot.error } : {}),
      set: new RegistrySet(setOptions),
    }
  }

  private ensureCacheDir(): void {
    if (!this.cacheDir) return
    try {
      mkdirSync(this.cacheDir, { recursive: true, mode: 0o700 })
    } catch (cause) {
      this.log?.('could not create the registry cache directory', cause)
    }
  }

  private invalidate(): void {
    this.state = undefined
    this.statusCache = []
    this.statusCheckedAt = 0
  }
}

function safeTarget(): string | undefined {
  try {
    return detectPlatformTarget()
  } catch {
    return undefined
  }
}

function withOfficialKey(
  sources: RegistrySource[],
  env?: NodeJS.ProcessEnv,
  log?: (message: string, detail?: unknown) => void
): RegistrySource[] {
  const envKey = releasePublicKey(env)
  if (!envKey || !isValidPublicKey(envKey)) {
    if (envKey) log?.('CLARA_RELEASE_PUBLIC_KEY is not a valid Ed25519 public key; ignoring it')
    return sources
  }
  return sources.map((source) =>
    source.id === 'official' && !source.publicKey ? { ...source, publicKey: envKey } : source
  )
}

function validateSourceId(value: string): string {
  const id = value.trim()
  if (!REGISTRY_SOURCE_ID_PATTERN.test(id)) {
    throw new RegistryAdminError(
      400,
      'invalid_registry_source',
      'A registry source id must be 1-32 lowercase letters, numbers, or dashes.'
    )
  }
  return id
}

function validatePriority(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new RegistryAdminError(
      400,
      'invalid_registry_priority',
      'The priority must be an integer.'
    )
  }
  return value
}

function normalizeSourceUrl(value: string): string {
  try {
    return normalizeRegistryBaseUrl(value)
  } catch (cause) {
    throw new RegistryAdminError(400, 'invalid_registry_url', errorMessage(cause))
  }
}

function validatePublicKey(value: string): string {
  const key = value.trim()
  if (!key || key.length > MAX_PUBLIC_KEY_LENGTH) {
    throw new RegistryAdminError(400, 'invalid_registry_public_key', 'The public key is invalid.')
  }
  if (!isValidPublicKey(key)) {
    throw new RegistryAdminError(
      400,
      'invalid_registry_public_key',
      'The public key must be an Ed25519 PEM or base64 SPKI key.'
    )
  }
  return key
}

function buildSource(
  input: RegistrySourceCreateInput,
  defaults: { priority: number }
): RegistrySourceConfig {
  return {
    url: normalizeSourceUrl(input.url),
    priority: input.priority === undefined ? defaults.priority : validatePriority(input.priority),
    trusted: input.trusted === undefined ? true : Boolean(input.trusted),
    enabled: input.enabled === undefined ? true : Boolean(input.enabled),
    ...(input.publicKey ? { publicKey: validatePublicKey(input.publicKey) } : {}),
  }
}

function mapSource(
  source: RegistrySource,
  health: RegistrySourceHealth | undefined
): RegistrySourceView {
  const status: RegistrySourceAdminStatus = !source.enabled
    ? 'disabled'
    : (health?.status ?? 'unchecked')
  return {
    id: source.id,
    url: source.url,
    priority: source.priority,
    trusted: source.trusted,
    enabled: source.enabled,
    publicKeyConfigured: Boolean(source.publicKey),
    status,
    ...(health
      ? {
          checkedAt: health.checkedAt,
          signed: health.signed,
          verified: health.verified,
          fromCache: health.fromCache,
          stale: health.stale,
          counts: health.counts,
        }
      : {}),
    errors: health?.errors ?? [],
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
