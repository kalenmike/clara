/**
 * The hub's multi-source registry service.
 *
 * It owns one `RegistrySet` over `config.json`, reloads the set when that file
 * changes, and maps verified registry documents into the panel and public API
 * DTOs. Adapters and themes share the same source, priority, trust, shadowing,
 * and signature rules; nothing here re-implements the hash chain.
 */

import { mkdirSync } from 'node:fs'
import { INSTALL_KINDS } from '@clara/adapter-install'
import {
  detectPlatformTarget,
  isValidPublicKey,
  normalizeRegistryBaseUrl,
  REGISTRY_SOURCE_ID_PATTERN,
  RegistrySet,
  resolveDownloadUrl,
  type RegistryCandidate,
  type RegistryCatalogEntry,
  type RegistryConfig,
  type RegistryResolution,
  type RegistrySource,
  type RegistrySourceConfig,
  type RegistrySourceHealth,
  type RegistrySection,
  type RegistryThemeFile,
} from '@clara/registry'
import type {
  PanelInstallManifest,
  PanelInstallRegistry,
  PanelInstallRegistryCandidate,
  PanelInstallRegistryEntry,
  PanelRegistryCandidate,
  PanelRegistryCatalog,
  PanelRegistryIgnored,
  PanelRegistryPackage,
  PanelRegistrySource,
  PanelRegistrySourceInput,
  PanelRegistrySourceStatus,
  PanelRegistrySources,
  PanelThemeCatalog,
  PanelThemeCatalogEntry,
} from '@clara/shared-types'
import type { ServerConfig } from '../config.ts'
import { PanelControlError } from '../panel/controls.ts'
import { RegistryConfigStore, type RegistryConfigSnapshot } from './config-store.ts'

const STATUS_CACHE_MS = 5 * 60_000
const MAX_ERROR_LENGTH = 240
const MAX_PUBLIC_KEY_LENGTH = 8_192

export type RegistryServiceOptions = {
  config: ServerConfig
  store?: RegistryConfigStore
  fetchImpl?: typeof fetch
  now?: () => number
  target?: string
  env?: NodeJS.ProcessEnv
  kinds?: readonly string[]
  log?: (message: string, detail?: unknown) => void
}

export type ResolvedAdapterInstall = {
  kind: string
  registryId: string
  provider: string
  sourceUrl: string
  manifestUrl: string
  installUrl: string
  manifest: PanelInstallManifest
  candidate: RegistryCandidate
}

export type AdapterManifestResult = {
  manifest: PanelInstallManifest
  registryId: string
  provider: string
  sourceUrl: string
  manifestUrl: string
}

export type ThemeFileInput = {
  registryId: string
  provider: string
  product: string
  version: string
  /** The manifest file reference, or the theme id. */
  file: string
}

export type ThemeFileResult = {
  bytes: Buffer
  contentType: string
  url: string
}

type State = {
  revision: string
  config: RegistryConfig
  sources: RegistrySource[]
  set: RegistrySet
  error?: string
}

type LoadedPackageView = {
  provider?: string
  section: RegistrySection
  product: string
}

type LoadedSourceView = {
  packageList?: LoadedPackageView[]
}

/** The registry package has no public package enumeration yet. */
type RegistrySetInspection = {
  loaded?: Map<string, LoadedSourceView>
}

export class RegistryService {
  private readonly options: RegistryServiceOptions
  private readonly store: RegistryConfigStore
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly target: string
  private readonly env: NodeJS.ProcessEnv
  private readonly kinds: readonly string[]
  private state?: State
  private statusCheckedAt = 0
  private statusCache: PanelRegistrySource[] = []

  constructor(options: RegistryServiceOptions) {
    this.options = options
    this.store =
      options.store ??
      new RegistryConfigStore({ path: options.config.registriesPath, env: options.env })
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.target = options.target ?? detectPlatformTarget()
    this.env = options.env ?? process.env
    this.kinds = options.kinds ?? INSTALL_KINDS
  }

  path(): string {
    return this.options.config.registriesPath
  }

  /** All configured sources with their last observed health. */
  async sources(force = false): Promise<PanelRegistrySources> {
    const state = await this.ensureSet(force)
    const sources = await this.sourceStatuses(state, force)
    return {
      path: this.options.config.registriesPath,
      provider: 'clara',
      checkedAt: new Date(this.now()).toISOString(),
      sources,
      ...(state.error ? { error: state.error } : {}),
    }
  }

  async checkSource(id: string, force = true): Promise<PanelRegistrySource> {
    const result = await this.sources(force)
    const source = result.sources.find((entry) => entry.id === id)
    if (!source) {
      throw new PanelControlError(
        404,
        'registry_source_not_found',
        `No registry source named ${id}.`
      )
    }
    return source
  }

  async addSource(input: PanelRegistrySourceInput): Promise<PanelRegistrySources> {
    const id = validateSourceId(input.id)
    const current = this.store.read()
    if (current.config.registries[id]) {
      throw new PanelControlError(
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

  async updateSource(
    id: string,
    input: Partial<PanelRegistrySourceInput>
  ): Promise<PanelRegistrySources> {
    const sourceId = validateSourceId(id)
    const current = this.store.read()
    const existing = current.config.registries[sourceId]
    if (!existing) {
      throw new PanelControlError(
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

  async deleteSource(id: string): Promise<PanelRegistrySources> {
    const sourceId = validateSourceId(id)
    const current = this.store.read()
    if (!current.config.registries[sourceId]) {
      throw new PanelControlError(
        404,
        'registry_source_not_found',
        `No registry source named ${sourceId}.`
      )
    }
    if (Object.keys(current.config.registries).length <= 1) {
      throw new PanelControlError(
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

  /** Every harness kind across every enabled source. */
  async adapterCatalog(force = false): Promise<PanelInstallRegistry> {
    const state = await this.ensureSet(force)
    const checkedAt = new Date(this.now()).toISOString()
    const sources = await this.sourceStatuses(state, force)
    const entries = await Promise.all(
      this.kinds.map((kind) => this.adapterEntry(state, kind, checkedAt))
    )
    return {
      provider: 'clara',
      checkedAt,
      sources,
      entries,
      ...(state.error ? { error: state.error } : {}),
    }
  }

  /** The install manifest for one chosen source, or the winning candidate. */
  async resolveAdapter(
    kind: string,
    registryId?: string,
    force = false
  ): Promise<ResolvedAdapterInstall> {
    const state = await this.ensureSet(force)
    let resolution: RegistryResolution
    try {
      resolution = await state.set.resolve({
        provider: 'clara',
        section: 'adapters',
        product: kind,
      })
    } catch (cause) {
      throw new PanelControlError(
        404,
        'adapter_release_missing',
        `No adapter release is published for ${kind}: ${errorMessage(cause)}`
      )
    }
    const candidate = registryId
      ? resolution.candidates.find((entry) => entry.source === validateSourceId(registryId))
      : resolution.candidate
    if (!candidate) {
      if (registryId && resolution.ignored.some((entry) => entry.source === registryId)) {
        throw new PanelControlError(
          409,
          'registry_source_untrusted',
          `Registry source ${registryId} is not trusted to publish the clara provider.`
        )
      }
      throw new PanelControlError(
        404,
        'adapter_release_missing',
        registryId
          ? `Registry source ${registryId} does not publish an adapter release for ${kind}.`
          : `No adapter release is published for ${kind}.`
      )
    }
    try {
      return resolvedAdapter(kind, candidate)
    } catch (cause) {
      throw new PanelControlError(
        422,
        'adapter_manifest_invalid',
        `The ${kind} release from ${candidate.source} is incomplete: ${errorMessage(cause)}`
      )
    }
  }

  async adapterManifest(kind: string, registryId?: string): Promise<AdapterManifestResult> {
    const resolved = await this.resolveAdapter(kind, registryId)
    return {
      manifest: resolved.manifest,
      registryId: resolved.registryId,
      provider: resolved.provider,
      sourceUrl: resolved.sourceUrl,
      manifestUrl: resolved.manifestUrl,
    }
  }

  /** Every verified theme file the hub can serve. */
  async themeCatalog(force = false): Promise<PanelThemeCatalog> {
    const state = await this.ensureSet(force)
    const checkedAt = new Date(this.now()).toISOString()
    const sources = await this.sourceStatuses(state, force)
    const themes: PanelThemeCatalogEntry[] = []
    for (const coordinate of loadedThemeCoordinates(state.set)) {
      try {
        const resolution = await state.set.resolve({
          provider: coordinate.provider,
          section: 'themes',
          product: coordinate.product,
        })
        for (const candidate of resolution.candidates) {
          for (const theme of candidate.manifest.themes ?? []) {
            themes.push(themeEntry(candidate, theme))
          }
        }
      } catch (cause) {
        this.options.log?.(
          `could not read themes for ${coordinate.provider}/${coordinate.product}`,
          cause
        )
      }
    }
    themes.sort(
      (left, right) =>
        left.id.localeCompare(right.id) ||
        right.version.localeCompare(left.version) ||
        left.registryId.localeCompare(right.registryId)
    )
    return {
      provider: 'clara',
      checkedAt,
      themes,
      sources,
      ...(state.error ? { error: state.error } : {}),
    }
  }

  /** Every verified package coordinate across all registry sections. */
  async catalog(force = false): Promise<PanelRegistryCatalog> {
    const state = await this.ensureSet(force)
    const checkedAt = new Date(this.now()).toISOString()
    const sources = await this.sourceStatuses(state, force)
    const packages = (await state.set.catalog()).map(toPanelPackage)
    return {
      provider: 'clara',
      checkedAt,
      packages,
      sources,
      ...(state.error ? { error: state.error } : {}),
    }
  }

  /** Download and hash-check one theme file before handing it to the web. */
  async themeFile(input: ThemeFileInput): Promise<ThemeFileResult> {
    const registryId = validateSourceId(input.registryId)
    const state = await this.ensureSet(false)
    let resolution: RegistryResolution
    try {
      resolution = await state.set.resolve(
        {
          registry: registryId,
          provider: input.provider,
          section: 'themes',
          product: input.product,
        },
        { version: input.version }
      )
    } catch (cause) {
      throw new PanelControlError(
        404,
        'theme_not_found',
        `No theme package matches ${input.product}@${input.version}: ${errorMessage(cause)}`
      )
    }
    const candidate = resolution.candidates.find(
      (entry) => entry.source === registryId && entry.version === input.version
    )
    const theme = candidate?.manifest.themes?.find(
      (entry) => entry.file === input.file || entry.id === input.file
    )
    if (!candidate || !theme) {
      throw new PanelControlError(
        404,
        'theme_not_found',
        `No verified theme file ${input.file} exists for ${input.product}@${input.version}.`
      )
    }
    const file = await state.set.fetchTheme(candidate, theme)
    return { bytes: file.bytes, contentType: 'application/json; charset=utf-8', url: file.url }
  }

  private async ensureSet(force: boolean): Promise<State> {
    const snapshot = this.store.read()
    if (!this.state || this.state.revision !== snapshotKey(snapshot)) {
      this.state = this.buildState(snapshot)
      this.statusCache = []
      this.statusCheckedAt = 0
    }
    if (force) await this.state.set.refresh()
    else await this.state.set.load()
    return this.state
  }

  private buildState(snapshot: RegistryConfigSnapshot): State {
    this.ensureCacheDir()
    const sources = withOfficialKey(snapshot.sources, this.env, this.options.log)
    return {
      revision: snapshotKey(snapshot),
      config: snapshot.config,
      sources,
      error: snapshot.error,
      set: new RegistrySet({
        sources,
        cacheDir: this.options.config.registryCacheDir,
        fetchImpl: this.fetchImpl,
        now: this.now,
        target: this.target,
        cacheTtlMs: STATUS_CACHE_MS,
        allowStale: true,
      }),
    }
  }

  private ensureCacheDir(): void {
    try {
      mkdirSync(this.options.config.registryCacheDir, { recursive: true, mode: 0o700 })
    } catch (cause) {
      this.options.log?.('could not create the registry cache directory', cause)
    }
  }

  private async sourceStatuses(state: State, force: boolean): Promise<PanelRegistrySource[]> {
    if (!force && this.statusCache.length > 0 && this.now() - this.statusCheckedAt < 1_000) {
      return this.statusCache
    }
    const health = new Map<string, RegistrySourceHealth>()
    try {
      for (const entry of await state.set.status()) health.set(entry.source, entry)
    } catch (cause) {
      this.options.log?.('could not read registry source status', cause)
    }
    this.statusCache = state.sources.map((source) => mapSource(source, health.get(source.id)))
    this.statusCheckedAt = this.now()
    return this.statusCache
  }

  private invalidate(): void {
    this.state = undefined
    this.statusCache = []
    this.statusCheckedAt = 0
  }

  private async adapterEntry(
    state: State,
    kind: string,
    checkedAt: string
  ): Promise<PanelInstallRegistryEntry> {
    let resolution: RegistryResolution
    try {
      resolution = await state.set.resolve({
        provider: 'clara',
        section: 'adapters',
        product: kind,
      })
    } catch (cause) {
      return {
        kind,
        ok: false,
        checkedAt,
        candidates: [],
        shadowed: [],
        ignored: [],
        error: clip(errorMessage(cause)),
      }
    }
    const candidates = resolution.candidates
      .map((candidate) => adapterCandidate(kind, candidate))
      .filter((candidate): candidate is PanelInstallRegistryCandidate => candidate !== undefined)
    const selected =
      candidates.find((candidate) => candidate.selected) ??
      (resolution.candidate ? adapterCandidate(kind, resolution.candidate) : undefined)
    const ignored = resolution.ignored.map(toIgnored)
    if (!selected) {
      return {
        kind,
        ok: false,
        checkedAt,
        candidates,
        shadowed: candidates.filter((candidate) => !candidate.selected),
        ignored,
        error: resolution.ambiguous
          ? `More than one registry coordinate publishes ${kind}. Choose a source explicitly.`
          : `No adapter release is published for ${kind}.`,
      }
    }
    return {
      kind,
      ok: true,
      checkedAt,
      registryId: selected.registryId,
      provider: selected.provider,
      sourceUrl: selected.sourceUrl,
      priority: selected.priority,
      trusted: selected.trusted,
      signed: selected.signed,
      stale: selected.stale,
      manifestUrl: selected.manifestUrl,
      manifest: selected.manifest,
      candidates,
      shadowed: candidates.filter((candidate) => !candidate.selected),
      ignored,
    }
  }
}

function snapshotKey(snapshot: RegistryConfigSnapshot): string {
  return `${snapshot.revision}:${snapshot.error ?? ''}`
}

function withOfficialKey(
  sources: RegistrySource[],
  env: NodeJS.ProcessEnv,
  log?: (message: string, detail?: unknown) => void
): RegistrySource[] {
  const envKey = env.CLARA_RELEASE_PUBLIC_KEY?.trim()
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
    throw new PanelControlError(
      400,
      'invalid_registry_source',
      'A registry source id must be 1-32 lowercase letters, numbers, or dashes.'
    )
  }
  return id
}

function validatePriority(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new PanelControlError(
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
    throw new PanelControlError(400, 'invalid_registry_url', errorMessage(cause))
  }
}

function validatePublicKey(value: string): string {
  const key = value.trim()
  if (!key || key.length > MAX_PUBLIC_KEY_LENGTH) {
    throw new PanelControlError(400, 'invalid_registry_public_key', 'The public key is invalid.')
  }
  if (!isValidPublicKey(key)) {
    throw new PanelControlError(
      400,
      'invalid_registry_public_key',
      'The public key must be an Ed25519 PEM or base64 SPKI key.'
    )
  }
  return key
}

function buildSource(
  input: PanelRegistrySourceInput,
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
): PanelRegistrySource {
  const status: PanelRegistrySourceStatus = !source.enabled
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

function toPanelCandidate(candidate: RegistryCandidate): PanelRegistryCandidate {
  return {
    registryId: candidate.source,
    provider: candidate.provider ?? 'clara',
    section: 'adapters',
    product: candidate.product,
    version: candidate.version,
    sourceUrl: candidate.sourceUrl,
    priority: candidate.priority,
    trusted: candidate.trusted,
    signed: candidate.signed,
    stale: candidate.stale,
    selected: candidate.selected,
    ...(candidate.shadowedBy
      ? {
          shadowedBy: {
            registryId: candidate.shadowedBy.source,
            version: candidate.shadowedBy.version,
          },
        }
      : {}),
    manifestUrl: candidate.manifestUrl,
  }
}

function adapterCandidate(
  kind: string,
  candidate: RegistryCandidate
): PanelInstallRegistryCandidate | undefined {
  try {
    const manifest = toPanelManifest(kind, candidate)
    return {
      ...toPanelCandidate(candidate),
      manifest,
      installUrl: manifest.install,
    }
  } catch {
    return undefined
  }
}

function resolvedAdapter(kind: string, candidate: RegistryCandidate): ResolvedAdapterInstall {
  const manifest = toPanelManifest(kind, candidate)
  return {
    kind,
    registryId: candidate.source,
    provider: candidate.provider ?? 'clara',
    sourceUrl: candidate.sourceUrl,
    manifestUrl: candidate.manifestUrl,
    installUrl: manifest.install,
    manifest,
    candidate,
  }
}

export function toPanelManifest(kind: string, candidate: RegistryCandidate): PanelInstallManifest {
  const install = candidate.manifest.install
  if (!install) {
    throw new Error(`${kind} ${candidate.version} has no install script.`)
  }
  const artifacts: PanelInstallManifest['artifacts'] = {}
  for (const [target, artifact] of Object.entries(candidate.manifest.artifacts ?? {})) {
    artifacts[target] = {
      url: resolveDownloadUrl(
        artifact.url,
        candidate.manifestUrl,
        `The ${target} adapter artifact`
      ),
      sha256: artifact.sha256,
      ...(artifact.size !== undefined ? { size: artifact.size } : {}),
    }
  }
  return {
    schemaVersion: 1,
    harness: kind,
    version: candidate.version,
    ...(candidate.manifest.publishedAt ? { publishedAt: candidate.manifest.publishedAt } : {}),
    install: resolveDownloadUrl(install.url, candidate.manifestUrl, 'The adapter install script'),
    installSha256: install.sha256,
    artifacts,
  }
}

function toPanelPackage(entry: RegistryCatalogEntry): PanelRegistryPackage {
  return {
    registryId: entry.candidate.source,
    ...(entry.provider ? { provider: entry.provider } : {}),
    section: entry.section,
    product: entry.product,
    name: entry.name,
    ...(entry.description ? { description: entry.description } : {}),
    ...(entry.homepage ? { homepage: entry.homepage } : {}),
    ...(entry.tags ? { tags: entry.tags } : {}),
    latestVersion: entry.latestVersion,
    ...(entry.publishedAt ? { publishedAt: entry.publishedAt } : {}),
    versions: entry.versions,
    sourceCount: entry.sourceCount,
    priority: entry.candidate.priority,
    trusted: entry.candidate.trusted,
    signed: entry.candidate.signed,
    stale: entry.candidate.stale,
  }
}

function toIgnored(entry: RegistryResolution['ignored'][number]): PanelRegistryIgnored {
  return {
    registryId: entry.source,
    provider: entry.provider,
    section: entry.section,
    product: entry.product,
    version: entry.version,
    reason: entry.reason,
  }
}

function loadedThemeCoordinates(set: RegistrySet): Array<{
  provider: string
  section: 'themes'
  product: string
}> {
  const inspection = set as unknown as RegistrySetInspection
  const coordinates = new Map<string, { provider: string; section: 'themes'; product: string }>()
  for (const source of inspection.loaded?.values() ?? []) {
    for (const pkg of source.packageList ?? []) {
      if (pkg.section !== 'themes' || !pkg.provider) continue
      coordinates.set(`${pkg.provider}/${pkg.product}`, {
        provider: pkg.provider,
        section: 'themes',
        product: pkg.product,
      })
    }
  }
  return [...coordinates.values()]
}

function themeEntry(
  candidate: RegistryCandidate,
  theme: RegistryThemeFile
): PanelThemeCatalogEntry {
  return {
    registryId: candidate.source,
    provider: candidate.provider ?? 'clara',
    product: candidate.product,
    version: candidate.version,
    id: theme.id ?? candidate.product,
    ...(theme.name ? { name: theme.name } : {}),
    ...(theme.variant ? { variant: theme.variant } : {}),
    file: theme.file,
    sha256: theme.sha256,
    selected: candidate.selected,
    ...(candidate.shadowedBy
      ? {
          shadowedBy: {
            registryId: candidate.shadowedBy.source,
            version: candidate.shadowedBy.version,
          },
        }
      : {}),
    priority: candidate.priority,
    trusted: candidate.trusted,
    signed: candidate.signed,
    stale: candidate.stale,
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function clip(value: string): string {
  return value.length > MAX_ERROR_LENGTH ? `${value.slice(0, MAX_ERROR_LENGTH - 1)}…` : value
}
