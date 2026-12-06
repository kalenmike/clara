/**
 * Registry DTOs shared by the hub panel and the web client.
 *
 * The hub owns the registry sources and verifies every document before it is
 * exposed. These shapes never contain credentials and never identify a harness
 * SDK; they only describe Clara registry sources, adapter releases, and themes.
 */

export const REGISTRY_PROVIDER = 'clara' as const

export type RegistryProvider = typeof REGISTRY_PROVIDER

/** The provider that owns a registry section. Core is provider-less. */
export type PanelRegistrySection = 'core' | 'interfaces' | 'adapters' | 'plugins' | 'themes'

/**
 * `disabled` means the source is configured but not queried. `unchecked` is
 * used before the first load, or when the status could not be read.
 */
export type PanelRegistrySourceStatus =
  'ok' | 'unreachable' | 'invalid' | 'unsigned' | 'stale' | 'disabled' | 'unchecked'

export type PanelRegistryCounts = {
  sections: number
  providers: number
  packages: number
  versions: number
  artifacts: number
  themes: number
  plugins: number
}

/** One configured registry source with its last observed health. */
export type PanelRegistrySource = {
  id: string
  url: string
  priority: number
  trusted: boolean
  enabled: boolean
  /** A signature-verifying key is configured, from the file or the environment. */
  publicKeyConfigured: boolean
  status: PanelRegistrySourceStatus
  checkedAt?: string
  signed?: boolean
  verified?: boolean
  fromCache?: boolean
  stale?: boolean
  counts?: PanelRegistryCounts
  errors: string[]
}

/** The panel and web read the normalized source list through this shape. */
export type PanelRegistrySources = {
  /** Absolute path of `config.json`. */
  path: string
  provider: RegistryProvider
  checkedAt: string
  sources: PanelRegistrySource[]
  /** A config read error; the previously loaded config may still be used. */
  error?: string
}

/** One package coordinate with the candidate that won across every source. */
export type PanelRegistryPackage = {
  registryId: string
  provider?: string
  section: PanelRegistrySection
  product: string
  name: string
  description?: string
  homepage?: string
  tags?: string[]
  latestVersion: string
  publishedAt?: string
  versions: string[]
  sourceCount: number
  priority: number
  trusted: boolean
  signed: boolean
  stale: boolean
}

/** Every verified package coordinate the hub can expose to the Store. */
export type PanelRegistryCatalog = {
  provider: RegistryProvider
  checkedAt: string
  packages: PanelRegistryPackage[]
  sources: PanelRegistrySource[]
  error?: string
}

/** Add or replace one registry source from the panel. */
export type PanelRegistrySourceInput = {
  id: string
  url: string
  priority?: number
  trusted?: boolean
  enabled?: boolean
  /** `null` clears a stored key. Omit to keep the current key. */
  publicKey?: string | null
}

/** A candidate that lost to a higher-priority source for the same coordinate. */
export type PanelRegistryShadow = {
  registryId: string
  version: string
}

/** One resolved package candidate, before adapter-specific manifest mapping. */
export type PanelRegistryCandidate = {
  registryId: string
  provider: string
  section: PanelRegistrySection
  product: string
  version: string
  sourceUrl: string
  priority: number
  trusted: boolean
  signed: boolean
  stale: boolean
  /** True when this candidate won its coordinate across all sources. */
  selected: boolean
  shadowedBy?: PanelRegistryShadow
  manifestUrl: string
}

/** A `clara` package published by a source that may not shadow the owner. */
export type PanelRegistryIgnored = {
  registryId: string
  provider: string
  section: PanelRegistrySection
  product: string
  version: string
  reason: 'untrusted-provider-owner'
}

/** One downloadable adapter build in a registry manifest. */
export type PanelInstallArtifact = {
  url: string
  sha256: string
  size?: number
}

/**
 * The adapter install manifest the panel hands to a browser or terminal. It is
 * derived from a verified registry version manifest; the hub never downloads
 * the adapter artifact itself.
 */
export type PanelInstallManifest = {
  schemaVersion: 1
  harness: string
  version: string
  publishedAt?: string
  install: string
  installSha256: string
  artifacts: Record<string, PanelInstallArtifact>
}

/** A resolved adapter candidate with everything needed to render an install. */
export type PanelInstallRegistryCandidate = PanelRegistryCandidate & {
  manifest: PanelInstallManifest
  installUrl: string
}

/** One harness kind across every configured registry source. */
export type PanelInstallRegistryEntry = {
  kind: string
  ok: boolean
  checkedAt: string
  /** The winning candidate, when one resolved. */
  registryId?: string
  provider?: string
  sourceUrl?: string
  priority?: number
  trusted?: boolean
  signed?: boolean
  stale?: boolean
  manifestUrl?: string
  manifest?: PanelInstallManifest
  /** The version the paired adapter reports, when one has connected. */
  installedVersion?: string
  /** Where the paired adapter came from, when it reports provenance. */
  installedRegistryId?: string
  installedProvider?: string
  installedSourceUrl?: string
  /** Every accepted candidate, including the selected one. */
  candidates: PanelInstallRegistryCandidate[]
  /** Candidates that lost to a higher-priority source for the same kind. */
  shadowed: PanelInstallRegistryCandidate[]
  /** `clara` packages an untrusted source published. */
  ignored: PanelRegistryIgnored[]
  error?: string
}

/** The adapter catalog the panel renders instead of a single base URL. */
export type PanelInstallRegistry = {
  provider: RegistryProvider
  checkedAt: string
  sources: PanelRegistrySource[]
  entries: PanelInstallRegistryEntry[]
  error?: string
}

/** One theme file published by a verified theme package. */
export type PanelThemeCatalogEntry = {
  registryId: string
  provider: string
  product: string
  version: string
  id: string
  name?: string
  variant?: 'light' | 'dark'
  /** The file reference from the version manifest, relative to it. */
  file: string
  sha256: string
  selected: boolean
  shadowedBy?: PanelRegistryShadow
  priority: number
  trusted: boolean
  signed: boolean
  stale: boolean
}

/** Every theme file the hub can verify and serve to the web client. */
export type PanelThemeCatalog = {
  provider: RegistryProvider
  checkedAt: string
  themes: PanelThemeCatalogEntry[]
  sources: PanelRegistrySource[]
  error?: string
}
