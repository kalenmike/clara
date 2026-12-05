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

function asset(repo: string, tag: string, name: string): ReleaseAsset {
  const seed = sha256Hex(`${tag}:${name}`)
  return {
    name,
    size: 1_024 + Number.parseInt(seed.slice(0, 6), 16),
    digest: `sha256:${seed}`,
    browser_download_url: `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`,
  }
}
