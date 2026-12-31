/**
 * Loads enabled registry sources in parallel and resolves package candidates.
 *
 * Sources are isolated: one broken or unreachable source never hides another.
 * Core is provider-less; every other section is provider-scoped.
 */

import {
  OFFICIAL_SOURCE_ID,
  readRegistryConfig,
  registrySources,
  withOfficialRegistryOverride,
  type RegistryConfig,
  type RegistrySource,
} from './config.ts'
import {
  RegistrySourceClient,
  registryStatusForError,
  type RegistryFetchedFile,
  type RegistrySourceClientOptions,
  type RegistrySourceHealth,
  type RegistryVerifiedDocument,
} from './client.ts'
import { RegistryValidationError } from './schema.ts'
import { detectPlatformTarget, filterTargets, selectTargetArtifact } from './platform.ts'
import { formatRegistryQuery, parseRegistryQuery, type RegistryQuery } from './query.ts'
import {
  isRegistryVersion,
  latestVersion,
  selectVersion,
  sortVersionsDescending,
  versionSatisfies,
  compareVersions,
} from './version.ts'
import {
  type RegistryArtifact,
  type RegistryMasterIndex,
  type RegistryPackageManifest,
  type RegistryPluginEntry,
  type RegistryProvider,
  type RegistrySection,
  type RegistrySectionIndex,
  type RegistryThemeFile,
  type RegistryVersionManifest,
} from './types.ts'

export type RegistryCandidate = {
  source: string
  provider?: string
  section: RegistrySection
  product: string
  version: string
  priority: number
  trusted: boolean
  signed: boolean
  stale: boolean
  fromCache: boolean
  sourceUrl: string
  package: RegistryPackageManifest
  manifest: RegistryVersionManifest
  manifestUrl: string
  artifacts: Record<string, RegistryArtifact>
  artifact?: RegistryArtifact
  target: string
  themes: RegistryThemeFile[]
  plugins: RegistryPluginEntry[]
  matchedPlugins: RegistryPluginEntry[]
  selected: boolean
  shadowedBy?: { source: string; version: string }
}

export type RegistryIgnored = {
  source: string
  provider: string
  section: RegistrySection
  product: string
  version: string
  reason: 'untrusted-provider-owner'
}

export type RegistryShadow = {
  candidate: RegistryCandidate
  by: { source: string; version: string }
}

export type RegistryResolution = {
  query: RegistryQuery
  queryText: string
  ambiguous: boolean
  coordinates: string[]
  candidate: RegistryCandidate | undefined
  selected: RegistryCandidate | undefined
  candidates: RegistryCandidate[]
  shadowed: RegistryShadow[]
  ignored: RegistryIgnored[]
  sources: string[]
}

/** One winning package coordinate across every loaded source. */
export type RegistryCatalogEntry = {
  provider?: string
  section: RegistrySection
  product: string
  name: string
  description?: string
  homepage?: string
  tags?: string[]
  latestVersion: string
  publishedAt?: string
  versions: string[]
  candidate: RegistryCandidate
  sourceCount: number
}

export type RegistryResolveOptions = {
  target?: string
  version?: string
  includePrerelease?: boolean
  /** Return every matching version, not just the selected one. */
  allVersions?: boolean
}

export type RegistrySetOptions = Omit<RegistrySourceClientOptions, 'source'> & {
  config?: RegistryConfig
  sources?: RegistrySource[]
  configPath?: string
  env?: NodeJS.ProcessEnv
  /** Default target for resolutions and artifact selection. */
  target?: string
}

type LoadedVersion = {
  version: string
  manifest: RegistryVersionManifest
  manifestUrl: string
}

type LoadedPackage = {
  source: RegistrySource
  provider?: string
  section: RegistrySection
  product: string
  manifest: RegistryPackageManifest
  manifestUrl: string
  versions: Map<string, LoadedVersion>
}

type LoadedSource = {
  source: RegistrySource
  client: RegistrySourceClient
  packageList: LoadedPackage[]
  signed: boolean
  stale: boolean
  fromCache: boolean
  health: RegistrySourceHealth
}

type Flags = { stale: boolean; fromCache: boolean }

type PackageSink = {
  packages: LoadedPackage[]
  packageKeys: Set<string>
  providers: Map<string, RegistryProvider>
}

const EMPTY_COUNTS = {
  sections: 0,
  providers: 0,
  packages: 0,
  versions: 0,
  artifacts: 0,
  themes: 0,
  plugins: 0,
}

export class RegistrySet {
  private readonly sources: RegistrySource[]
  private readonly clients = new Map<string, RegistrySourceClient>()
  private readonly loaded = new Map<string, LoadedSource>()
  private readonly health = new Map<string, RegistrySourceHealth>()
  private readonly now: () => number
  private readonly target?: string
  private loadPromise?: Promise<void>

  constructor(options: RegistrySetOptions = {}) {
    const loadedConfig =
      options.config ??
      (options.sources
        ? undefined
        : readRegistryConfig({ path: options.configPath, env: options.env }))
    const config = loadedConfig
      ? withOfficialRegistryOverride(loadedConfig, options.env)
      : undefined
    this.sources = options.sources ?? (config ? registrySources(config) : [])
    this.now = options.now ?? Date.now
    this.target = options.target
    const clientOptions: Omit<RegistrySourceClientOptions, 'source'> = {
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.now ? { now: options.now } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.maxDocumentBytes !== undefined
        ? { maxDocumentBytes: options.maxDocumentBytes }
        : {}),
      ...(options.maxArtifactBytes !== undefined
        ? { maxArtifactBytes: options.maxArtifactBytes }
        : {}),
      ...(options.cacheTtlMs !== undefined ? { cacheTtlMs: options.cacheTtlMs } : {}),
      ...(options.cacheDir ? { cacheDir: options.cacheDir } : {}),
      ...(options.allowStale !== undefined ? { allowStale: options.allowStale } : {}),
    }
    for (const source of this.sources) {
      if (!source.enabled) continue
      this.clients.set(source.id, new RegistrySourceClient({ source, ...clientOptions }))
    }
  }

  static fromConfig(config: RegistryConfig, options: RegistrySetOptions = {}): RegistrySet {
    return new RegistrySet({ ...options, config })
  }

  get sourceIds(): string[] {
    return this.sources.map((source) => source.id)
  }

  get disabledSourceIds(): string[] {
    return this.sources.filter((source) => !source.enabled).map((source) => source.id)
  }

  /** Load every enabled source once. Call `refresh` to fetch again. */
  async load(): Promise<void> {
    if (!this.loadPromise) this.loadPromise = this.loadAll()
    await this.loadPromise
  }

  async refresh(): Promise<void> {
    this.loaded.clear()
    this.health.clear()
    for (const client of this.clients.values()) client.clearCache()
    this.loadPromise = this.loadAll()
    await this.loadPromise
  }

  async status(): Promise<RegistrySourceHealth[]> {
    await this.load()
    return this.sources
      .filter((source) => source.enabled)
      .map((source) => this.health.get(source.id) ?? uncheckedHealth(source, this.now))
  }

  async resolve(
    input: string | RegistryQuery,
    options: RegistryResolveOptions = {}
  ): Promise<RegistryResolution> {
    await this.load()
    const query = parseRegistryQuery(input)
    const target = options.target ?? this.target ?? detectPlatformTarget()
    const coordinates = new Set<string>()
    const candidates: RegistryCandidate[] = []
    const ignored: RegistryIgnored[] = []

    for (const loaded of this.loaded.values()) {
      for (const entry of loaded.packageList) {
        if (!matchesQuery(entry, query)) continue
        coordinates.add(coordinate(entry.section, entry.provider, entry.product))
        const versions = selectedVersions(entry, options)
        for (const version of versions) {
          if (isUntrustedOwner(entry, loaded.source)) {
            ignored.push({
              source: loaded.source.id,
              provider: entry.provider ?? OFFICIAL_SOURCE_ID,
              section: entry.section,
              product: entry.product,
              version: version.version,
              reason: 'untrusted-provider-owner',
            })
            continue
          }
          candidates.push(toCandidate(loaded, entry, version, target))
        }
      }
    }

    candidates.sort((left, right) => {
      const coordinateOrder = coordinateOf(left).localeCompare(coordinateOf(right))
      return coordinateOrder !== 0 ? coordinateOrder : compareCandidates(left, right)
    })
    const shadowed: RegistryShadow[] = []
    let selected: RegistryCandidate | undefined
    for (let index = 0; index < candidates.length;) {
      const group = candidates
        .slice(index)
        .filter((entry) => coordinateOf(entry) === coordinateOf(candidates[index]!))
      index += group.length
      const winner = group[0]
      if (!winner) continue
      winner.selected = true
      if (!selected) selected = winner
      for (const shadow of group.slice(1)) {
        shadow.shadowedBy = { source: winner.source, version: winner.version }
        shadowed.push({ candidate: shadow, by: { source: winner.source, version: winner.version } })
      }
    }

    const ambiguous = query.section === undefined && coordinates.size > 1
    return {
      query,
      queryText: formatRegistryQuery(query),
      ambiguous,
      coordinates: [...coordinates].sort(),
      candidate: ambiguous ? undefined : selected,
      selected: ambiguous ? undefined : selected,
      candidates,
      shadowed,
      ignored,
      sources: [...this.loaded.keys()],
    }
  }

  async search(product: string, options: RegistryResolveOptions = {}): Promise<RegistryResolution> {
    return this.resolve(product, options)
  }

  /** Every loaded package coordinate with its winning candidate. */
  async catalog(): Promise<RegistryCatalogEntry[]> {
    await this.load()
    const coordinates = new Map<string, RegistryQuery>()
    for (const loaded of this.loaded.values()) {
      for (const entry of loaded.packageList) {
        coordinates.set(coordinate(entry.section, entry.provider, entry.product), {
          section: entry.section,
          ...(entry.provider ? { provider: entry.provider } : {}),
          product: entry.product,
        })
      }
    }
    const entries: RegistryCatalogEntry[] = []
    for (const query of coordinates.values()) {
      const resolution = await this.resolve(query)
      const candidate = latestCandidate(resolution.candidates)
      if (!candidate) continue
      entries.push({
        ...(candidate.provider ? { provider: candidate.provider } : {}),
        section: candidate.section,
        product: candidate.product,
        name: candidate.package.name,
        ...(candidate.package.description ? { description: candidate.package.description } : {}),
        ...(candidate.package.homepage ? { homepage: candidate.package.homepage } : {}),
        ...(candidate.package.tags ? { tags: candidate.package.tags } : {}),
        latestVersion: candidate.version,
        ...(candidate.manifest.publishedAt ? { publishedAt: candidate.manifest.publishedAt } : {}),
        versions: sortVersionsDescending(Object.keys(candidate.package.versions)),
        candidate,
        sourceCount: resolution.candidates.length,
      })
    }
    entries.sort(
      (left, right) =>
        left.section.localeCompare(right.section) || left.product.localeCompare(right.product)
    )
    return entries
  }

  async fetchArtifact(
    candidate: RegistryCandidate,
    target = candidate.target
  ): Promise<RegistryFetchedFile> {
    await this.load()
    const artifact =
      target === candidate.target && candidate.artifact
        ? candidate.artifact
        : selectTargetArtifact(candidate.artifacts, target)
    if (!artifact) {
      throw new Error(`No artifact matches ${target} for ${coordinateOf(candidate)}.`)
    }
    return this.client(candidate.source).fetchArtifact(artifact, candidate.manifestUrl)
  }

  async fetchTheme(
    candidate: RegistryCandidate,
    theme: RegistryThemeFile
  ): Promise<RegistryFetchedFile> {
    await this.load()
    return this.client(candidate.source).fetchTheme(theme, candidate.manifestUrl)
  }

  async fetchPlugin(
    candidate: RegistryCandidate,
    plugin: RegistryPluginEntry
  ): Promise<RegistryFetchedFile> {
    await this.load()
    return this.client(candidate.source).fetchPlugin(plugin, candidate.manifestUrl)
  }

  async fetchInstallScript(candidate: RegistryCandidate): Promise<RegistryFetchedFile> {
    await this.load()
    const script = candidate.manifest.install
    if (!script) throw new Error(`${coordinateOf(candidate)} has no install script.`)
    return this.client(candidate.source).fetchInstallScript(script, candidate.manifestUrl)
  }

  private client(source: string): RegistrySourceClient {
    const client = this.clients.get(source)
    if (!client) throw new Error(`Registry source "${source}" is not loaded.`)
    return client
  }

  private async loadAll(): Promise<void> {
    const enabled = this.sources.filter((source) => source.enabled)
    const results = await Promise.all(
      enabled.map(async (source) => {
        try {
          return { loaded: await this.loadSource(source) }
        } catch (cause) {
          return { source, error: cause }
        }
      })
    )
    this.loaded.clear()
    this.health.clear()
    for (const result of results) {
      if ('loaded' in result && result.loaded) {
        this.loaded.set(result.loaded.source.id, result.loaded)
        this.health.set(result.loaded.source.id, result.loaded.health)
      } else if ('source' in result && result.source) {
        this.health.set(result.source.id, failedHealth(result.source, result.error, this.now))
      }
    }
  }

  private async loadSource(source: RegistrySource): Promise<LoadedSource> {
    const client = this.client(source.id)
    const flags: Flags = { stale: false, fromCache: false }
    const sink: PackageSink = {
      packages: [],
      packageKeys: new Set(),
      providers: new Map(),
    }

    const master = await client.fetchMasterIndex()
    flags.stale ||= master.stale
    flags.fromCache ||= master.fromCache
    const seenProviders = new Set<string>()

    for (const [section, ref] of Object.entries(master.value.sections)) {
      if (!ref) continue
      const sectionIndex = await client.fetchSectionIndex(ref, master.url, {
        signed: section === 'core',
      })
      accumulate(flags, sectionIndex)
      checkSectionIndex(sectionIndex.value, section as RegistrySection)
      if (section === 'core') {
        await this.loadPackages(client, source, sectionIndex, sink, flags)
        continue
      }
      for (const [providerId, providerRef] of Object.entries(sectionIndex.value.providers ?? {})) {
        if (seenProviders.has(providerId)) continue
        seenProviders.add(providerId)
        await this.loadProvider(client, source, providerId, providerRef, sectionIndex, sink, flags)
      }
    }

    const health = successHealth(source, client, master, flags, sink, this.now)
    return {
      source,
      client,
      packageList: sink.packages,
      signed: master.signed,
      stale: flags.stale,
      fromCache: flags.fromCache,
      health,
    }
  }

  private async loadProvider(
    client: RegistrySourceClient,
    source: RegistrySource,
    providerId: string,
    ref: { url: string; sha256: string },
    parent: RegistryVerifiedDocument<RegistrySectionIndex>,
    sink: PackageSink,
    flags: Flags
  ): Promise<void> {
    const provider = await client.fetchProviderIndex(ref, parent.url)
    accumulate(flags, provider)
    if (provider.value.provider.id !== providerId) {
      throw new RegistryValidationError(
        `provider index ${provider.url}`,
        `declares "${provider.value.provider.id}" but the section lists "${providerId}"`
      )
    }
    sink.providers.set(providerId, provider.value.provider)

    for (const [section, sectionRef] of Object.entries(provider.value.sections)) {
      if (!sectionRef) continue
      const sectionIndex = await client.fetchSectionIndex(sectionRef, provider.url)
      accumulate(flags, sectionIndex)
      checkSectionIndex(sectionIndex.value, section as RegistrySection, providerId)
      if (sectionIndex.value.provider !== providerId) {
        throw new RegistryValidationError(
          `section index ${sectionIndex.url}`,
          `must name provider "${providerId}"`
        )
      }
      await this.loadPackages(client, source, sectionIndex, sink, flags)
    }
  }

  private async loadPackages(
    client: RegistrySourceClient,
    source: RegistrySource,
    sectionIndex: RegistryVerifiedDocument<RegistrySectionIndex>,
    sink: PackageSink,
    flags: Flags
  ): Promise<void> {
    const section = sectionIndex.value.section
    const provider = sectionIndex.value.provider
    for (const [product, ref] of Object.entries(sectionIndex.value.packages ?? {})) {
      const key = coordinate(section, provider, product)
      if (sink.packageKeys.has(key)) continue
      sink.packageKeys.add(key)
      const packageManifest = await client.fetchPackageManifest(ref, sectionIndex.url)
      accumulate(flags, packageManifest)
      checkPackage(packageManifest.value, section, provider, product)
      const versions = new Map<string, LoadedVersion>()
      for (const [version, versionRef] of Object.entries(packageManifest.value.versions)) {
        const manifest = await client.fetchVersionManifest(versionRef, packageManifest.url)
        accumulate(flags, manifest)
        checkVersion(manifest.value, section, provider, product, version)
        versions.set(version, {
          version,
          manifest: manifest.value,
          manifestUrl: manifest.url,
        })
      }
      sink.packages.push({
        source,
        provider,
        section,
        product,
        manifest: packageManifest.value,
        manifestUrl: packageManifest.url,
        versions,
      })
    }
  }
}

function accumulate(flags: Flags, document: RegistryVerifiedDocument<unknown>): void {
  flags.stale ||= document.stale
  flags.fromCache ||= document.fromCache
}

function matchesQuery(entry: LoadedPackage, query: RegistryQuery): boolean {
  if (entry.product !== query.product) return false
  if (query.section && entry.section !== query.section) return false
  if (query.provider && entry.provider !== query.provider) return false
  if (query.registry && entry.source.id !== query.registry) return false
  return true
}

function selectedVersions(entry: LoadedPackage, options: RegistryResolveOptions): LoadedVersion[] {
  const versions = [...entry.versions.keys()]
  if (options.allVersions) {
    const filtered = options.version
      ? versions.filter((version) => requestedVersion(version, options.version!))
      : versions
    return sortVersionsDescending(filtered).map((version) => entry.versions.get(version)!)
  }
  const selected = options.version
    ? selectVersion(versions, options.version)
    : (entry.manifest.latest ??
      latestVersion(versions, { includePrerelease: options.includePrerelease }))
  const found = selected ? entry.versions.get(selected) : undefined
  return found ? [found] : []
}

function requestedVersion(version: string, requested: string): boolean {
  if (isRegistryVersion(requested)) return version === requested
  return versionSatisfies(version, requested)
}

function toCandidate(
  loaded: LoadedSource,
  entry: LoadedPackage,
  version: LoadedVersion,
  target: string
): RegistryCandidate {
  const artifacts = version.manifest.artifacts ?? {}
  const plugins = version.manifest.plugins ?? []
  const matchedPlugins = filterTargets(plugins, target)
  return {
    source: loaded.source.id,
    ...(entry.provider ? { provider: entry.provider } : {}),
    section: entry.section,
    product: entry.product,
    version: version.version,
    priority: loaded.source.priority,
    trusted: loaded.source.trusted,
    signed: loaded.signed,
    stale: loaded.stale,
    fromCache: loaded.fromCache,
    sourceUrl: loaded.client.baseUrl,
    package: entry.manifest,
    manifest: version.manifest,
    manifestUrl: version.manifestUrl,
    artifacts,
    ...(selectTargetArtifact(artifacts, target)
      ? { artifact: selectTargetArtifact(artifacts, target) }
      : {}),
    target,
    themes: version.manifest.themes ?? [],
    plugins,
    matchedPlugins,
    selected: false,
  }
}

/**
 * The newest candidate by version across every enabled source. Source priority,
 * then official, then source id break exact-version ties. Callers pass the
 * candidates for one coordinate.
 */
export function latestCandidate(
  candidates: readonly RegistryCandidate[]
): RegistryCandidate | undefined {
  return [...candidates].sort((left, right) => {
    const version = compareVersions(right.version, left.version)
    if (version !== 0) return version
    return compareCandidates(left, right)
  })[0]
}

function compareCandidates(left: RegistryCandidate, right: RegistryCandidate): number {
  if (left.priority !== right.priority) return right.priority - left.priority
  if (left.source !== right.source) {
    if (left.source === OFFICIAL_SOURCE_ID) return -1
    if (right.source === OFFICIAL_SOURCE_ID) return 1
    return left.source.localeCompare(right.source)
  }
  return compareVersions(right.version, left.version)
}

function isUntrustedOwner(entry: LoadedPackage, source: RegistrySource): boolean {
  return entry.provider === 'clara' && source.id !== OFFICIAL_SOURCE_ID && !source.trusted
}

function coordinate(
  section: RegistrySection,
  provider: string | undefined,
  product: string
): string {
  return `${provider ?? ''}/${section}/${product}`
}

function coordinateOf(candidate: RegistryCandidate): string {
  return coordinate(candidate.section, candidate.provider, candidate.product)
}

function checkSectionIndex(
  value: RegistrySectionIndex,
  section: RegistrySection,
  provider?: string
): void {
  if (value.section !== section) {
    throw new RegistryValidationError('section index', `must name section "${section}"`)
  }
  if (provider !== undefined && value.provider !== provider) {
    throw new RegistryValidationError('section index', `must name provider "${provider}"`)
  }
}

function checkPackage(
  value: RegistryPackageManifest,
  section: RegistrySection,
  provider: string | undefined,
  product: string
): void {
  if (value.section !== section || value.product !== product) {
    throw new RegistryValidationError('package manifest', `must describe ${section}/${product}`)
  }
  if ((value.provider ?? undefined) !== provider) {
    throw new RegistryValidationError(
      'package manifest',
      `provider must be ${provider ?? 'absent'}`
    )
  }
}

function checkVersion(
  value: RegistryVersionManifest,
  section: RegistrySection,
  provider: string | undefined,
  product: string,
  version: string
): void {
  if (
    value.section !== section ||
    value.product !== product ||
    value.version !== version ||
    (value.provider ?? undefined) !== provider
  ) {
    throw new RegistryValidationError(
      'version manifest',
      `must describe ${coordinate(section, provider, product)}@${version}`
    )
  }
}

function successHealth(
  source: RegistrySource,
  client: RegistrySourceClient,
  master: RegistryVerifiedDocument<RegistryMasterIndex>,
  flags: Flags,
  sink: PackageSink,
  now: () => number
): RegistrySourceHealth {
  const counts = { ...EMPTY_COUNTS }
  counts.sections = Object.keys(master.value.sections).length
  counts.providers = sink.providers.size
  counts.packages = sink.packages.length
  for (const entry of sink.packages) {
    counts.versions += entry.versions.size
    for (const version of entry.versions.values()) {
      counts.artifacts += Object.keys(version.manifest.artifacts ?? {}).length
      counts.themes += version.manifest.themes?.length ?? 0
      counts.plugins += version.manifest.plugins?.length ?? 0
    }
  }
  const status = flags.stale ? 'stale' : master.signed ? 'ok' : 'unsigned'
  return {
    source: source.id,
    url: client.baseUrl,
    status,
    checkedAt: new Date(now()).toISOString(),
    signed: master.signed,
    verified: master.verified,
    fromCache: flags.fromCache,
    stale: flags.stale,
    counts,
    errors: [],
  }
}

function failedHealth(
  source: RegistrySource,
  cause: unknown,
  now: () => number
): RegistrySourceHealth {
  return {
    source: source.id,
    url: source.url,
    status: registryStatusForError(cause),
    checkedAt: new Date(now()).toISOString(),
    signed: false,
    verified: false,
    fromCache: false,
    stale: false,
    counts: { ...EMPTY_COUNTS },
    errors: [cause instanceof Error ? cause.message : String(cause)],
  }
}

function uncheckedHealth(source: RegistrySource, now: () => number): RegistrySourceHealth {
  return failedHealth(source, new Error('The source was not checked.'), now)
}
