/**
 * The Clara registry wire documents.
 *
 * Layout under a source base (`.../v1`):
 *   index.json                       signed master index
 *   core/index.json                  signed core section index
 *   <section>/index.json             section -> provider index refs
 *   providers/<provider>/index.json  provider metadata -> section refs
 *   <section>/<product>/index.json   package manifest -> version refs
 *   <section>/<product>/<version>.json
 *
 * Every reference carries the SHA-256 of the exact child bytes. Signatures are
 * detached Ed25519 files beside the master and core indexes.
 */

export const REGISTRY_SCHEMA_VERSION = 1

export const REGISTRY_SECTIONS = ['core', 'interfaces', 'adapters', 'plugins', 'themes'] as const
export type RegistrySection = (typeof REGISTRY_SECTIONS)[number]

export const PROVIDER_SECTIONS = ['interfaces', 'adapters', 'plugins', 'themes'] as const
export type ProviderRegistrySection = (typeof PROVIDER_SECTIONS)[number]

export const REGISTRY_SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/
export const REGISTRY_PRODUCT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/
export const REGISTRY_TARGET_PATTERN = /^[a-z0-9*][a-z0-9_-]{0,63}$/
export const REGISTRY_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
export const REGISTRY_SHA256_PATTERN = /^[a-f0-9]{64}$/i

/** A hash-chained child document. Relative URLs resolve against the parent. */
export type RegistryDocumentRef = {
  url: string
  sha256: string
}

/** A downloadable package artifact, always size-checked and hash-checked. */
export type RegistryArtifact = {
  url: string
  sha256: string
  size: number
}

/** An install script named by a version manifest. */
export type RegistryInstallScript = {
  url: string
  sha256: string
  size?: number
}

/** One theme file shipped by a theme package version. */
export type RegistryThemeFile = {
  file: string
  sha256: string
  id?: string
  name?: string
  variant?: 'light' | 'dark'
}

/** One plugin contribution, optionally pinned to a harness target. */
export type RegistryPluginEntry = {
  id: string
  name?: string
  target?: string
  url: string
  sha256: string
  size?: number
}

export type RegistryProvider = {
  id: string
  name: string
  homepage?: string
  /** Optional provider signing key, exposed for future per-provider checks. */
  publicKey?: string
}

export type RegistryMasterIndex = {
  schemaVersion: typeof REGISTRY_SCHEMA_VERSION
  generatedAt?: string
  sections: Partial<Record<RegistrySection, RegistryDocumentRef>>
}

/**
 * A core section lists packages directly. Every other section lists provider
 * indexes, keeping core provider-less.
 */
export type RegistrySectionIndex = {
  schemaVersion: typeof REGISTRY_SCHEMA_VERSION
  section: RegistrySection
  generatedAt?: string
  /** Present on a provider-scoped package list. */
  provider?: string
  packages?: Record<string, RegistryDocumentRef>
  providers?: Record<string, RegistryDocumentRef>
}

export type RegistryProviderIndex = {
  schemaVersion: typeof REGISTRY_SCHEMA_VERSION
  provider: RegistryProvider
  sections: Partial<Record<ProviderRegistrySection, RegistryDocumentRef>>
}

export type RegistryPackageManifest = {
  schemaVersion: typeof REGISTRY_SCHEMA_VERSION
  section: RegistrySection
  provider?: string
  product: string
  name: string
  description?: string
  homepage?: string
  latest?: string
  tags?: string[]
  versions: Record<string, RegistryDocumentRef>
}

export type RegistryVersionManifest = {
  schemaVersion: typeof REGISTRY_SCHEMA_VERSION
  section: RegistrySection
  provider?: string
  product: string
  version: string
  publishedAt?: string
  name?: string
  description?: string
  artifacts?: Record<string, RegistryArtifact>
  install?: RegistryInstallScript
  themes?: RegistryThemeFile[]
  plugins?: RegistryPluginEntry[]
}

/** Any document that can be parsed from registry JSON. */
export type RegistryDocument =
  | RegistryMasterIndex
  | RegistrySectionIndex
  | RegistryProviderIndex
  | RegistryPackageManifest
  | RegistryVersionManifest

export function isRegistrySection(value: unknown): value is RegistrySection {
  return typeof value === 'string' && (REGISTRY_SECTIONS as readonly string[]).includes(value)
}

export function isProviderSection(value: unknown): value is ProviderRegistrySection {
  return typeof value === 'string' && (PROVIDER_SECTIONS as readonly string[]).includes(value)
}
