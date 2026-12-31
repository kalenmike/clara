/**
 * The hub's multi-source registry service.
 *
 * It owns one `RegistrySet` over `config.json`, reloads the set when that file
 * changes, and maps verified registry documents into the panel and public API
 * DTOs. Adapters and themes share the same source, priority, trust, shadowing,
 * and signature rules; nothing here re-implements the hash chain.
 */

import { INSTALL_KINDS } from '@clara/adapter-install'
import {
  REGISTRY_SOURCE_ID_PATTERN,
  RegistrySourceAdmin,
  RegistrySet,
  latestCandidate,
  resolveDownloadUrl,
  type RegistryCandidate,
  type RegistryCatalogEntry,
  type RegistryAdminSession,
  type RegistryResolution,
  type RegistrySection,
  type RegistrySourceAdminCounts,
  type RegistrySourceView,
  type RegistrySourcesView,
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
import type { RegistryConfigStore } from './config-store.ts'

const MAX_ERROR_LENGTH = 240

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
  private readonly admin: RegistrySourceAdmin
  private readonly now: () => number
  private readonly kinds: readonly string[]

  constructor(options: RegistryServiceOptions) {
    this.options = options
    this.now = options.now ?? Date.now
    this.kinds = options.kinds ?? INSTALL_KINDS
    this.admin = new RegistrySourceAdmin({
      path: options.config.registriesPath,
      ...(options.env ? { env: options.env } : {}),
      ...(options.store ? { store: options.store } : {}),
      cacheDir: options.config.registryCacheDir,
      fetchImpl: options.fetchImpl ?? fetch,
      now: this.now,
      ...(options.target ? { target: options.target } : {}),
      ...(options.log ? { log: options.log } : {}),
    })
  }

  path(): string {
    return this.options.config.registriesPath
  }

  /** All configured sources with their last observed health. */
  async sources(force = false): Promise<PanelRegistrySources> {
    return toPanelSources(await this.admin.sources(force))
  }

  async checkSource(id: string, force = true): Promise<PanelRegistrySource> {
    return toPanelSource(await this.admin.checkSource(id, force))
  }

  async addSource(input: PanelRegistrySourceInput): Promise<PanelRegistrySources> {
    return toPanelSources(await this.admin.addSource(input))
  }

  async updateSource(
    id: string,
    input: Partial<PanelRegistrySourceInput>
  ): Promise<PanelRegistrySources> {
    return toPanelSources(await this.admin.updateSource(id, input))
  }

  async deleteSource(id: string): Promise<PanelRegistrySources> {
    return toPanelSources(await this.admin.deleteSource(id))
  }

  /** Every harness kind across every enabled source. */
  async adapterCatalog(force = false): Promise<PanelInstallRegistry> {
    const state = await this.admin.session(force)
    const checkedAt = new Date(this.now()).toISOString()
    const sources = await this.panelSourceStatuses(state, force)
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

  /** The install manifest for one chosen source, or the priority winner. */
  async resolveAdapter(
    kind: string,
    registryId?: string,
    force = false
  ): Promise<ResolvedAdapterInstall> {
    const state = await this.admin.session(force)
    const resolution = await this.adapterResolution(state, kind)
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
    return this.buildResolvedAdapter(kind, candidate)
  }

  /**
   * The newest adapter release across active enabled, trusted sources. Used
   * by self-update so a newer release on a lower-priority source still wins.
   */
  async resolveLatestAdapter(kind: string, force = false): Promise<ResolvedAdapterInstall> {
    const state = await this.admin.session(force)
    const resolution = await this.adapterResolution(state, kind)
    const candidate = latestCandidate(resolution.candidates)
    if (!candidate) {
      throw new PanelControlError(
        404,
        'adapter_release_missing',
        `No adapter release is published for ${kind}.`
      )
    }
    return this.buildResolvedAdapter(kind, candidate)
  }

  private async adapterResolution(
    state: RegistryAdminSession,
    kind: string
  ): Promise<RegistryResolution> {
    try {
      return await state.set.resolve({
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
  }

  private buildResolvedAdapter(kind: string, candidate: RegistryCandidate): ResolvedAdapterInstall {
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
    const state = await this.admin.session(force)
    const checkedAt = new Date(this.now()).toISOString()
    const sources = await this.panelSourceStatuses(state, force)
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
    const state = await this.admin.session(force)
    const checkedAt = new Date(this.now()).toISOString()
    const sources = await this.panelSourceStatuses(state, force)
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
    const state = await this.admin.session(false)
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

  private async panelSourceStatuses(
    state: RegistryAdminSession,
    force: boolean
  ): Promise<PanelRegistrySource[]> {
    return (await this.admin.sourceStatuses(state, force)).map(toPanelSource)
  }

  private async adapterEntry(
    state: RegistryAdminSession,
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

function toPanelSources(view: RegistrySourcesView): PanelRegistrySources {
  return {
    path: view.path,
    provider: 'clara',
    checkedAt: view.checkedAt,
    sources: view.sources.map(toPanelSource),
    ...(view.error ? { error: view.error } : {}),
  }
}

function toPanelSource(source: RegistrySourceView): PanelRegistrySource {
  const status: PanelRegistrySourceStatus = source.status
  return {
    id: source.id,
    url: source.url,
    priority: source.priority,
    trusted: source.trusted,
    enabled: source.enabled,
    publicKeyConfigured: source.publicKeyConfigured,
    status,
    ...(source.checkedAt !== undefined ? { checkedAt: source.checkedAt } : {}),
    ...(source.signed !== undefined ? { signed: source.signed } : {}),
    ...(source.verified !== undefined ? { verified: source.verified } : {}),
    ...(source.fromCache !== undefined ? { fromCache: source.fromCache } : {}),
    ...(source.stale !== undefined ? { stale: source.stale } : {}),
    ...(source.counts !== undefined ? { counts: toPanelCounts(source.counts) } : {}),
    errors: [...source.errors],
  }
}

function toPanelCounts(
  counts: RegistrySourceAdminCounts
): NonNullable<PanelRegistrySource['counts']> {
  return {
    sections: counts.sections,
    providers: counts.providers,
    packages: counts.packages,
    versions: counts.versions,
    artifacts: counts.artifacts,
    themes: counts.themes,
    plugins: counts.plugins,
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

function toPanelManifest(kind: string, candidate: RegistryCandidate): PanelInstallManifest {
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
