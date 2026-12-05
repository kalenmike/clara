import {
  REGISTRY_SCHEMA_VERSION,
  parseRegistryPackageManifest,
  parseRegistryVersionManifest,
  sortVersionsDescending,
  type RegistryDocumentRef,
  type RegistrySection,
  type RegistryThemeFile,
} from '@clara/registry'
import type { ArtifactMap, SitePackage } from './types.ts'
import { relativeUrl, type RegistryWriter } from './write.ts'

export type ThemeFileInput = {
  rel: string
  id: string
  name: string
  variant?: 'light' | 'dark'
}

/** One version of a package, with its artifacts, themes, or install script. */
export type PublishVersionInput = {
  version: string
  publishedAt?: string
  artifacts?: ArtifactMap
  themes?: ThemeFileInput[]
  /** v1-relative path to an install script written before this call. */
  installRel?: string
}

export type PublishPackageHistoryInput = {
  section: RegistrySection
  provider?: string
  product: string
  name: string
  description?: string
  /** Every release for the package. Order is ignored and normalized newest-first. */
  versions: readonly PublishVersionInput[]
  /** Defaults to the newest stable version, or the newest prerelease if none. */
  latest?: string
}

export type PublishPackageInput = {
  section: RegistrySection
  provider?: string
  product: string
  name: string
  description?: string
  version: string
  publishedAt?: string
  artifacts?: ArtifactMap
  themes?: ThemeFileInput[]
  /** v1-relative path to an install script written before this call. */
  installRel?: string
}

export type PublishedPackage = {
  packageRel: string
  versionRel: string
  site: SitePackage
}

/**
 * Write every version manifest first, then one package manifest that references
 * them all. The versions map is newest-first and `latest` names the stable
 * version the installer and site point at.
 */
export function publishPackageHistory(
  writer: RegistryWriter,
  input: PublishPackageHistoryInput
): PublishedPackage {
  const ordered = orderVersions(input.versions, input.product)
  const latest = resolveLatest(input.latest, ordered, input.product)
  const directory = packageDirectory(input)
  const packageRel = `${directory}/index.json`
  const versionPaths = new Map<string, string>()
  const versionRefs: Record<string, RegistryDocumentRef> = {}

  for (const entry of ordered) {
    const versionRel = `${directory}/${entry.version}.json`
    writeVersionManifest(writer, input, entry, versionRel)
    versionPaths.set(entry.version, versionRel)
    versionRefs[entry.version] = writer.ref(packageRel, versionRel)
  }

  const packageManifest = parseRegistryPackageManifest({
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    section: input.section,
    ...(input.provider ? { provider: input.provider } : {}),
    product: input.product,
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    latest,
    versions: versionRefs,
  })
  writer.writeJson(packageRel, packageManifest)

  const latestEntry = ordered.find((entry) => entry.version === latest)!
  const latestVersionRel = versionPaths.get(latest)!
  return {
    packageRel,
    versionRel: latestVersionRel,
    site: {
      section: input.section,
      ...(input.provider ? { provider: input.provider } : {}),
      product: input.product,
      name: input.name,
      version: latest,
      versions: ordered.map((entry) => entry.version),
      manifestPath: packageRel,
      versionPath: latestVersionRel,
      artifacts: sortedArtifacts(latestEntry.artifacts),
      ...(latestEntry.installRel ? { installPath: latestEntry.installRel } : {}),
    },
  }
}

/** Backwards-compatible single-version wrapper around `publishPackageHistory`. */
export function publishPackage(
  writer: RegistryWriter,
  input: PublishPackageInput
): PublishedPackage {
  return publishPackageHistory(writer, {
    section: input.section,
    ...(input.provider ? { provider: input.provider } : {}),
    product: input.product,
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    versions: [
      {
        version: input.version,
        ...(input.publishedAt ? { publishedAt: input.publishedAt } : {}),
        ...(input.artifacts ? { artifacts: input.artifacts } : {}),
        ...(input.themes ? { themes: input.themes } : {}),
        ...(input.installRel ? { installRel: input.installRel } : {}),
      },
    ],
    latest: input.version,
  })
}

function packageDirectory(input: PublishPackageHistoryInput): string {
  return input.section === 'core'
    ? `core/${input.product}`
    : `providers/${input.provider}/${input.section}/${input.product}`
}

function orderVersions(
  versions: readonly PublishVersionInput[],
  product: string
): PublishVersionInput[] {
  if (versions.length === 0) throw new Error(`Package ${product} has no versions.`)
  const byVersion = new Map<string, PublishVersionInput>()
  for (const entry of versions) {
    if (byVersion.has(entry.version)) {
      throw new Error(`Package ${product} lists version ${entry.version} more than once.`)
    }
    byVersion.set(entry.version, entry)
  }
  return sortVersionsDescending(byVersion.keys()).map((version) => byVersion.get(version)!)
}

function resolveLatest(
  requested: string | undefined,
  ordered: readonly PublishVersionInput[],
  product: string
): string {
  if (requested !== undefined) {
    if (!ordered.some((entry) => entry.version === requested)) {
      throw new Error(`Package ${product} latest ${requested} is not listed.`)
    }
    return requested
  }
  const stable = ordered.find((entry) => !entry.version.includes('-'))
  return (stable ?? ordered[0]!).version
}

function writeVersionManifest(
  writer: RegistryWriter,
  input: PublishPackageHistoryInput,
  entry: PublishVersionInput,
  versionRel: string
): void {
  const themes: RegistryThemeFile[] = (entry.themes ?? []).map((theme) => {
    const ref = writer.ref(versionRel, theme.rel)
    return {
      file: ref.url,
      sha256: ref.sha256,
      id: theme.id,
      name: theme.name,
      ...(theme.variant ? { variant: theme.variant } : {}),
    }
  })

  const installRel = entry.installRel
  const install = installRel
    ? (() => {
        const file = writer.files.get(installRel)
        if (!file) throw new Error(`Missing install script ${installRel}.`)
        return {
          url: relativeUrl(versionRel, installRel),
          sha256: file.sha256,
          size: file.bytes.length,
        }
      })()
    : undefined

  const versionManifest = parseRegistryVersionManifest({
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    section: input.section,
    ...(input.provider ? { provider: input.provider } : {}),
    product: input.product,
    version: entry.version,
    ...(entry.publishedAt ? { publishedAt: entry.publishedAt } : {}),
    name: input.name,
    artifacts: entry.artifacts,
    ...(themes.length > 0 ? { themes } : {}),
    ...(install ? { install } : {}),
  })
  writer.writeJson(versionRel, versionManifest)
}

function sortedArtifacts(artifacts: ArtifactMap | undefined): SitePackage['artifacts'] {
  return Object.values(artifacts ?? {}).sort((left, right) => left.url.localeCompare(right.url))
}
