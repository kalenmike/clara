import { sha256Hex } from '@clara/registry'
import { ADAPTER_TARGETS, CLI_PLATFORMS } from './releases.ts'
import type { AdapterKind, Release, ReleaseAsset } from './types.ts'

export type FixtureReleaseSet = {
  core: Release
  desktop: Release
  tui: Release
  adapters: Release
}

export type FixtureOptions = {
  coreVersion?: string
  desktopVersion?: string
  tuiVersion?: string
  adapterVersion?: string
  repo?: string
  publishedAt?: string
}

/** Raw fixture releases for every channel, before material conversion. */
export type FixtureReleaseHistory = {
  core: Release[]
  desktop: Release[]
  tui: Release[]
  adapters: Partial<Record<AdapterKind, Release[]>>
  /** Legacy `adapters-v*` bundles that still ship every kind together. */
  legacyAdapters: Release[]
}

export type FixtureHistoryOptions = {
  coreVersions?: readonly string[]
  desktopVersions?: readonly string[]
  tuiVersions?: readonly string[]
  adapterVersions?: Partial<Record<AdapterKind, readonly string[]>>
  legacyAdapterVersions?: readonly string[]
  repo?: string
  publishedAt?: string
}

const ADAPTER_KINDS: AdapterKind[] = ['opencode', 'claude', 'pi', 'antigravity', 'codex']

/**
 * Deterministic release metadata for offline builds and tests. Digests are
 * committed to the fixture data rather than downloaded, exactly like the
 * GitHub release API reports them.
 */
export function createFixtureReleases(options: FixtureOptions = {}): FixtureReleaseSet {
  const coreVersion = options.coreVersion ?? '0.2.0'
  const desktopVersion = options.desktopVersion ?? '0.2.0'
  const tuiVersion = options.tuiVersion ?? '0.2.0'
  const adapterVersion = options.adapterVersion ?? '0.1.0'
  const repo = options.repo ?? 'kalenmike/clara'
  const publishedAt = options.publishedAt ?? '2026-12-01T00:00:00.000Z'

  const coreTag = `v${coreVersion}`
  const desktopTag = `desktop-v${desktopVersion}`
  const tuiTag = `tui-v${tuiVersion}`
  const adapterTag = `adapters-v${adapterVersion}`

  const coreAssets = CLI_PLATFORMS.map((platform) =>
    asset(
      repo,
      coreTag,
      platform.startsWith('win32-') ? `clara-${platform}.zip` : `clara-${platform}.tar.gz`
    )
  )

  const desktopAssets = [
    asset(repo, desktopTag, `Clara_${desktopVersion}_aarch64.dmg`),
    asset(repo, desktopTag, `Clara_${desktopVersion}_x64.dmg`),
    asset(repo, desktopTag, `Clara_${desktopVersion}_amd64.AppImage`),
    asset(repo, desktopTag, `Clara_${desktopVersion}_x64-setup.exe`),
    asset(repo, desktopTag, `Clara_${desktopVersion}_aarch64.AppImage`),
    asset(repo, desktopTag, `Clara_${desktopVersion}_arm64-setup.exe`),
  ]

  const tuiAssets = CLI_PLATFORMS.map((platform) =>
    asset(repo, tuiTag, `clara-tui-${platform}${platform.startsWith('win32-') ? '.exe' : ''}`)
  )

  const adapterAssets: ReleaseAsset[] = []
  for (const kind of ['opencode', 'claude', 'pi'] satisfies AdapterKind[]) {
    for (const target of ADAPTER_TARGETS) {
      adapterAssets.push(
        asset(repo, adapterTag, `clara-adapter-${kind}-v${adapterVersion}-${target}.tar.gz`)
      )
    }
  }

  return {
    core: { tag: coreTag, publishedAt, assets: coreAssets },
    desktop: { tag: desktopTag, publishedAt, assets: desktopAssets },
    tui: { tag: tuiTag, publishedAt, assets: tuiAssets },
    adapters: { tag: adapterTag, publishedAt, assets: adapterAssets },
  }
}

/**
 * A multi-version fixture history: every channel has more than one release,
 * adapter kinds release independently, and one legacy bundle remains readable.
 */
export function createFixtureReleaseHistory(
  options: FixtureHistoryOptions = {}
): FixtureReleaseHistory {
  const coreVersions = options.coreVersions ?? ['0.1.0', '0.2.0']
  const desktopVersions = options.desktopVersions ?? ['0.1.0', '0.2.0']
  const tuiVersions = options.tuiVersions ?? ['0.1.0', '0.2.0']
  const adapterVersions: Partial<Record<AdapterKind, readonly string[]>> =
    options.adapterVersions ?? {
      opencode: ['0.2.0', '0.2.1'],
      claude: ['0.3.0'],
      pi: ['0.1.1'],
      antigravity: ['0.1.0'],
    }
  const legacyAdapterVersions = options.legacyAdapterVersions ?? ['0.1.0']
  const repo = options.repo ?? 'kalenmike/clara'
  const publishedAt = options.publishedAt ?? '2026-12-01T00:00:00.000Z'

  const core = coreVersions.map((version, index) =>
    coreFixtureRelease(repo, version, historyTime(publishedAt, index))
  )
  const desktop = desktopVersions.map((version, index) =>
    desktopFixtureRelease(repo, version, historyTime(publishedAt, index))
  )
  const tui = tuiVersions.map((version, index) =>
    tuiFixtureRelease(repo, version, historyTime(publishedAt, index))
  )

  const adapters: Partial<Record<AdapterKind, Release[]>> = {}
  for (const kind of ADAPTER_KINDS) {
    const versions = adapterVersions[kind] ?? []
    adapters[kind] = versions.map((version, index) =>
      adapterKindFixtureRelease(repo, kind, version, historyTime(publishedAt, index))
    )
  }

  const legacyAdapters = legacyAdapterVersions.map((version, index) =>
    legacyAdapterFixtureRelease(repo, version, historyTime(publishedAt, index))
  )

  return { core, desktop, tui, adapters, legacyAdapters }
}

function coreFixtureRelease(repo: string, version: string, publishedAt: string): Release {
  const tag = `v${version}`
  const assets = CLI_PLATFORMS.map((platform) =>
    asset(
      repo,
      tag,
      platform.startsWith('win32-') ? `clara-${platform}.zip` : `clara-${platform}.tar.gz`
    )
  )
  return { tag, publishedAt, assets }
}

function desktopFixtureRelease(repo: string, version: string, publishedAt: string): Release {
  const tag = `desktop-v${version}`
  const assets = [
    asset(repo, tag, `Clara_${version}_aarch64.dmg`),
    asset(repo, tag, `Clara_${version}_x64.dmg`),
    asset(repo, tag, `Clara_${version}_amd64.AppImage`),
    asset(repo, tag, `Clara_${version}_x64-setup.exe`),
    asset(repo, tag, `Clara_${version}_aarch64.AppImage`),
    asset(repo, tag, `Clara_${version}_arm64-setup.exe`),
  ]
  return { tag, publishedAt, assets }
}

function tuiFixtureRelease(repo: string, version: string, publishedAt: string): Release {
  const tag = `tui-v${version}`
  const assets = CLI_PLATFORMS.map((platform) =>
    asset(repo, tag, `clara-tui-${platform}${platform.startsWith('win32-') ? '.exe' : ''}`)
  )
  return { tag, publishedAt, assets }
}

function adapterKindFixtureRelease(
  repo: string,
  kind: AdapterKind,
  version: string,
  publishedAt: string
): Release {
  const tag = `adapter-${kind}-v${version}`
  const assets = ADAPTER_TARGETS.map((target) =>
    asset(repo, tag, `clara-adapter-${kind}-v${version}-${target}.tar.gz`)
  )
  return { tag, publishedAt, assets }
}

function legacyAdapterFixtureRelease(repo: string, version: string, publishedAt: string): Release {
  const tag = `adapters-v${version}`
  const assets: ReleaseAsset[] = []
  for (const kind of ADAPTER_KINDS) {
    for (const target of ADAPTER_TARGETS) {
      assets.push(asset(repo, tag, `clara-adapter-${kind}-v${version}-${target}.tar.gz`))
    }
  }
  return { tag, publishedAt, assets }
}

function historyTime(base: string, index: number): string {
  const date = new Date(base)
  if (Number.isNaN(date.getTime())) return base
  date.setUTCDate(date.getUTCDate() + index)
  return date.toISOString()
}

function asset(repo: string, tag: string, name: string): ReleaseAsset {
  const seed = sha256Hex(`${tag}:${name}`)
  return {
    name,
    size: 1_024 + Number.parseInt(seed.slice(0, 6), 16),
    digest: `sha256:${seed}`,
    browser_download_url: `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`,
  }
}
