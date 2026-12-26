import type { KeyObject } from 'node:crypto'
import type { ProviderRegistrySection, RegistryArtifact, RegistrySection } from '@clara/registry'

/** One GitHub release asset, as much as the registry needs. */
export type ReleaseAsset = {
  name: string
  size?: number
  digest?: string
  browser_download_url?: string
}

/** One GitHub release with its assets. */
export type Release = {
  tag: string
  publishedAt?: string
  assets: ReleaseAsset[]
}

export type AdapterKind = 'opencode' | 'claude' | 'pi' | 'antigravity' | 'codex'

export type ArtifactMap = Record<string, RegistryArtifact>

export type CoreRelease = {
  version: string
  tag: string
  publishedAt?: string
  artifacts: ArtifactMap
}

export type DesktopRelease = CoreRelease

export type TuiRelease = CoreRelease

export type AdapterRelease = {
  version: string
  tag: string
  publishedAt?: string
  adapters: Partial<Record<AdapterKind, ArtifactMap>>
}

/** Every released version for one channel, newest first once sorted. */
type CoreReleaseHistory = CoreRelease[]
type DesktopReleaseHistory = DesktopRelease[]
type TuiReleaseHistory = TuiRelease[]

/** Per-kind adapter history; legacy bundles are merged into each kind. */
export type AdapterReleaseHistory = Partial<Record<AdapterKind, AdapterRelease[]>>

/**
 * Full version history for every channel. Wave 2 passes this to the builder;
 * `latest` is selected from the stable versions while the full set is emitted
 * into each package manifest.
 */
export type ReleaseHistory = {
  core: CoreReleaseHistory
  desktop: DesktopReleaseHistory
  tui: TuiReleaseHistory
  adapters: AdapterReleaseHistory
}

/** A validated theme file from `themes/clara`. */
export type ThemeSource = {
  id: string
  version: string
  name: string
  file: string
  bytes: Buffer
}

/**
 * The installer convenience document. It is a projection of the core section,
 * not a second source of truth: `check` compares it with the core version
 * manifest.
 */
export type InstallerProjection = {
  schemaVersion: 1
  generatedAt?: string
  version: string
  tag?: string
  publishedAt?: string
  artifacts: ArtifactMap
}

/** One package row rendered into the static package index. */
export type SitePackage = {
  section: RegistrySection
  provider?: string
  product: string
  name: string
  version: string
  /** All published versions, newest first. Optional until the builder emits history. */
  versions?: string[]
  manifestPath: string
  versionPath: string
  artifacts: RegistryArtifact[]
  installPath?: string
}

export type BuildRegistryOptions = {
  outDir: string
  /** Canonical base ending in `/v1`; embedded in installers and the site. */
  baseUrl: string
  /** Every core version to publish. */
  core?: CoreRelease[]
  /** Every desktop version to publish. */
  desktop?: DesktopRelease[]
  /** Every terminal version to publish. */
  tui?: TuiRelease[]
  /** Per-kind adapter histories, with legacy bundles already merged in. */
  adapters?: AdapterReleaseHistory
  themes?: ThemeSource[]
  signingKey?: KeyObject
  /** Local development registries are partial and unsigned. */
  allowUnsigned?: boolean
  /** Full deployments include every required section. */
  full?: boolean
  /**
   * Explicit provider sections to emit. Core is always emitted. Supplying this
   * skips the full-deployment completeness checks so partial trees can include
   * interfaces alongside adapters and themes.
   */
  sections?: readonly ProviderRegistrySection[]
  now?: Date
  templatesDir: string
}

export type BuildRegistryResult = {
  packages: SitePackage[]
  coreVersion?: string
}
