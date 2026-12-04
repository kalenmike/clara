import {
  REGISTRY_SCHEMA_VERSION,
  parseRegistryPackageManifest,
  parseRegistryVersionManifest,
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

/** Write a version manifest, then the package manifest that references it. */
export function publishPackage(
  writer: RegistryWriter,
  input: PublishPackageInput
): PublishedPackage {
  const directory =
    input.section === 'core'
      ? `core/${input.product}`
      : `providers/${input.provider}/${input.section}/${input.product}`
  const versionRel = `${directory}/${input.version}.json`

  const themes: RegistryThemeFile[] = (input.themes ?? []).map((theme) => {
    const ref = writer.ref(versionRel, theme.rel)
    return {
      file: ref.url,
      sha256: ref.sha256,
      id: theme.id,
      name: theme.name,
      ...(theme.variant ? { variant: theme.variant } : {}),
    }
  })

  const install = input.installRel
    ? (() => {
        const file = writer.files.get(input.installRel)
        if (!file) throw new Error(`Missing install script ${input.installRel}.`)
        return {
          url: relativeUrl(versionRel, input.installRel),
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
    version: input.version,
    ...(input.publishedAt ? { publishedAt: input.publishedAt } : {}),
    name: input.name,
    artifacts: input.artifacts,
    ...(themes.length > 0 ? { themes } : {}),
    ...(install ? { install } : {}),
  })
  writer.writeJson(versionRel, versionManifest)

  const packageManifest = parseRegistryPackageManifest({
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    section: input.section,
    ...(input.provider ? { provider: input.provider } : {}),
    product: input.product,
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    latest: input.version,
    versions: { [input.version]: writer.ref(versionRel, versionRel) },
  })
  const packageRel = `${directory}/index.json`
  writer.writeJson(packageRel, packageManifest)

  return {
    packageRel,
    versionRel,
    site: {
      section: input.section,
      ...(input.provider ? { provider: input.provider } : {}),
      product: input.product,
      name: input.name,
      version: input.version,
      manifestPath: packageRel,
      versionPath: versionRel,
      artifacts: Object.values(input.artifacts ?? {}).sort((left, right) =>
        left.url.localeCompare(right.url)
      ),
      ...(input.installRel ? { installPath: input.installRel } : {}),
    },
  }
}
