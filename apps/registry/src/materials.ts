import { REGISTRY_VERSION_PATTERN, type RegistryArtifact } from '@clara/registry'
import { ADAPTER_TARGETS, CLI_PLATFORMS, versionFromTag } from './releases.ts'
import type {
  AdapterKind,
  AdapterRelease,
  ArtifactMap,
  CoreRelease,
  DesktopRelease,
  Release,
  ReleaseAsset,
  TuiRelease,
} from './types.ts'

const DESKTOP_SPECS = [
  { target: 'darwin-arm64', pattern: /^Clara_.*_aarch64\.dmg$/i, required: true },
  { target: 'darwin-x64', pattern: /^Clara_.*_x64\.dmg$/i, required: true },
  { target: 'linux-x64', pattern: /^Clara_.*_amd64\.AppImage$/, required: true },
  { target: 'win32-x64', pattern: /^Clara_.*_x64.*-setup\.exe$/i, required: true },
  { target: 'linux-arm64', pattern: /^Clara_.*_aarch64\.AppImage$/, required: false },
  { target: 'win32-arm64', pattern: /^Clara_.*_arm64.*-setup\.exe$/i, required: false },
] as const

export function releaseVersion(release: Release, label: string): string {
  const version = versionFromTag(release.tag)
  if (!version || !REGISTRY_VERSION_PATTERN.test(version)) {
    throw new Error(`Cannot derive a ${label} version from ${release.tag}.`)
  }
  return version
}

export function coreReleaseFrom(release: Release): CoreRelease {
  const version = releaseVersion(release, 'core')
  const artifacts: ArtifactMap = {}
  for (const platform of CLI_PLATFORMS) {
    const names = platform.startsWith('win32-')
      ? [`clara-${platform}.zip`, `clara-${platform}.tar.gz`]
      : [`clara-${platform}.tar.gz`]
    const asset = findFirst(release, names)
    if (!asset) {
      throw new Error(
        `Core release ${release.tag} has no archive for ${platform} (looked for ${names.join(', ')}).`
      )
    }
    artifacts[platform] = artifactFor(asset, release.tag)
  }
  return { version, tag: release.tag, ...publishedAt(release), artifacts }
}

export function desktopReleaseFrom(release: Release): DesktopRelease {
  const version = releaseVersion(release, 'desktop')
  const artifacts: ArtifactMap = {}
  for (const spec of DESKTOP_SPECS) {
    const asset = release.assets.find((entry) => spec.pattern.test(entry.name))
    if (!asset) {
      if (spec.required) {
        throw new Error(`Desktop release ${release.tag} has no asset for ${spec.target}.`)
      }
      continue
    }
    artifacts[spec.target] = artifactFor(asset, release.tag)
  }
  return { version, tag: release.tag, ...publishedAt(release), artifacts }
}

export function tuiReleaseFrom(release: Release): TuiRelease {
  const version = releaseVersion(release, 'terminal')
  const artifacts: ArtifactMap = {}
  for (const target of CLI_PLATFORMS) {
    const name = `clara-tui-${target}${target.startsWith('win32-') ? '.exe' : ''}`
    const asset = release.assets.find((entry) => entry.name === name)
    if (!asset) {
      throw new Error(`Terminal release ${release.tag} has no asset ${name}.`)
    }
    artifacts[target] = artifactFor(asset, release.tag)
  }
  return { version, tag: release.tag, ...publishedAt(release), artifacts }
}

export function adapterReleaseFrom(
  release: Release,
  kinds: readonly AdapterKind[]
): AdapterRelease {
  const version = releaseVersion(release, 'adapter')
  const adapters: Partial<Record<AdapterKind, ArtifactMap>> = {}
  for (const kind of kinds) {
    const artifacts: ArtifactMap = {}
    for (const target of ADAPTER_TARGETS) {
      const name = `clara-adapter-${kind}-v${version}-${target}.tar.gz`
      const asset = release.assets.find((entry) => entry.name === name)
      if (!asset) {
        throw new Error(`Adapter release ${release.tag} has no asset ${name}.`)
      }
      artifacts[target] = artifactFor(asset, release.tag)
    }
    adapters[kind] = artifacts
  }
  return { version, tag: release.tag, ...publishedAt(release), adapters }
}

export function requiredDesktopTargets(): string[] {
  return DESKTOP_SPECS.filter((spec) => spec.required).map((spec) => spec.target)
}

export function optionalDesktopTargets(): string[] {
  return DESKTOP_SPECS.filter((spec) => !spec.required).map((spec) => spec.target)
}

function findFirst(release: Release, names: readonly string[]): ReleaseAsset | undefined {
  return names
    .map((name) => release.assets.find((entry) => entry.name === name))
    .find((asset): asset is ReleaseAsset => asset !== undefined)
}

function artifactFor(asset: ReleaseAsset, tag: string): RegistryArtifact {
  if (typeof asset.browser_download_url !== 'string' || !asset.browser_download_url) {
    throw new Error(`Release asset ${asset.name} in ${tag} has no browser_download_url.`)
  }
  let url: URL
  try {
    url = new URL(asset.browser_download_url)
  } catch {
    throw new Error(`Release asset ${asset.name} in ${tag} has an invalid URL.`)
  }
  if (url.protocol !== 'https:') {
    throw new Error(`Release asset ${asset.name} in ${tag} is not served over HTTPS.`)
  }
  const metadata = assetDigest(asset)
  return { url: url.toString(), sha256: metadata.sha256, size: metadata.size }
}

function assetDigest(asset: ReleaseAsset): { sha256: string; size: number } {
  const digest = typeof asset.digest === 'string' ? asset.digest.trim() : ''
  const match = /^sha256:([0-9a-fA-F]{64})$/.exec(digest)
  if (!match) {
    throw new Error(
      `Release asset ${asset.name} has no SHA-256 digest. Re-upload it so GitHub reports one.`
    )
  }
  if (!Number.isInteger(asset.size) || (asset.size ?? 0) <= 0) {
    throw new Error(`Release asset ${asset.name} has no positive size.`)
  }
  return { sha256: match[1]!.toLowerCase(), size: asset.size! }
}

function publishedAt(release: Release): { publishedAt?: string } {
  return release.publishedAt ? { publishedAt: release.publishedAt } : {}
}
