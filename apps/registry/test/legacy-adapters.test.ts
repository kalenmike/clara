import { describe, expect, it } from 'vitest'
import { createFixtureReleaseHistory } from '../src/fixtures.ts'
import { assembleReleaseHistory } from '../src/history.ts'
import { adapterReleaseFromKind, adapterReleasesFromLegacy } from '../src/materials.ts'
import type { AdapterKind, Release } from '../src/types.ts'

const ALL_KINDS: AdapterKind[] = ['opencode', 'claude', 'pi', 'antigravity', 'codex']
const LEGACY_KINDS: AdapterKind[] = ['opencode', 'claude', 'pi']

function legacyBundle(): Release {
  const [release] = createFixtureReleaseHistory().legacyAdapters
  if (!release) throw new Error('Fixture history has no legacy adapter bundle.')
  return release
}

function onlyKinds(release: Release, kinds: readonly AdapterKind[]): Release {
  return {
    ...release,
    assets: release.assets.filter((asset) =>
      kinds.some((kind) => asset.name.startsWith(`clara-adapter-${kind}-`))
    ),
  }
}

function dropAsset(release: Release, name: string): Release {
  return { ...release, assets: release.assets.filter((asset) => asset.name !== name) }
}

describe('legacy adapter bundles', () => {
  it('skips kinds that the bundle predates without failing', () => {
    const release = onlyKinds(legacyBundle(), LEGACY_KINDS)

    const releases = adapterReleasesFromLegacy(release, ALL_KINDS)

    expect(releases.map((entry) => entry.version)).toEqual(['0.1.0', '0.1.0', '0.1.0'])
    expect(releases.map((entry) => Object.keys(entry.adapters)).map((keys) => keys.sort())).toEqual(
      [['opencode'], ['claude'], ['pi']]
    )
    for (const entry of releases) {
      for (const artifacts of Object.values(entry.adapters)) {
        expect(Object.keys(artifacts ?? {})).toHaveLength(8)
      }
    }
  })

  it('emits no legacy version for kinds missing from the bundle', () => {
    const sources = createFixtureReleaseHistory({ adapterVersions: {} })
    const assembled = assembleReleaseHistory({
      ...sources,
      legacyAdapters: [onlyKinds(legacyBundle(), LEGACY_KINDS)],
    })

    for (const kind of LEGACY_KINDS) {
      expect(assembled.adapters[kind]?.map((release) => release.tag)).toEqual(['adapters-v0.1.0'])
    }
    for (const kind of ['antigravity', 'codex'] satisfies AdapterKind[]) {
      expect(assembled.adapters[kind] ?? []).toEqual([])
    }
  })

  it('throws when a kind has only some of its target assets', () => {
    const release = dropAsset(
      onlyKinds(legacyBundle(), LEGACY_KINDS),
      'clara-adapter-claude-v0.1.0-darwin-arm64.tar.gz'
    )

    expect(() => adapterReleasesFromLegacy(release, ALL_KINDS)).toThrow(
      'Adapter release adapters-v0.1.0 has no asset clara-adapter-claude-v0.1.0-darwin-arm64.tar.gz.'
    )
  })

  it('still throws when a per-kind release is missing an asset', () => {
    const [release] = createFixtureReleaseHistory().adapters.opencode ?? []
    if (!release) throw new Error('Fixture history has no per-kind opencode release.')
    const incomplete = dropAsset(release, 'clara-adapter-opencode-v0.2.0-win32-arm64.tar.gz')

    expect(() => adapterReleaseFromKind(incomplete, 'opencode')).toThrow(
      'Adapter release adapter-opencode-v0.2.0 has no asset clara-adapter-opencode-v0.2.0-win32-arm64.tar.gz.'
    )
  })
})
