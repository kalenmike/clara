import { describe, expect, it } from 'vitest'
import { createFixtureReleaseHistory } from '../src/fixtures.ts'
import { assembleReleaseHistory } from '../src/history.ts'

describe('release history assembly', () => {
  it('maps each channel and merges legacy bundles newest-first', () => {
    const assembled = assembleReleaseHistory(createFixtureReleaseHistory())

    expect(assembled.core.map((release) => release.version)).toEqual(['0.2.0', '0.1.0'])
    expect(assembled.desktop.map((release) => release.version)).toEqual(['0.2.0', '0.1.0'])
    expect(assembled.tui.map((release) => release.version)).toEqual(['0.2.0', '0.1.0'])

    expect(
      assembled.adapters.opencode?.map((release) => `${release.version}:${release.tag}`)
    ).toEqual([
      '0.2.1:adapter-opencode-v0.2.1',
      '0.2.0:adapter-opencode-v0.2.0',
      '0.1.0:adapters-v0.1.0',
    ])
    expect(
      assembled.adapters.claude?.map((release) => `${release.version}:${release.tag}`)
    ).toEqual(['0.3.0:adapter-claude-v0.3.0', '0.1.0:adapters-v0.1.0'])
    expect(assembled.adapters.pi?.map((release) => `${release.version}:${release.tag}`)).toEqual([
      '0.1.1:adapter-pi-v0.1.1',
      '0.1.0:adapters-v0.1.0',
    ])
  })

  it('prefers a per-kind release over the legacy bundle for the same version', () => {
    const sources = createFixtureReleaseHistory({ legacyAdapterVersions: ['0.2.1'] })
    const assembled = assembleReleaseHistory(sources)
    const opencode = assembled.adapters.opencode ?? []
    const duplicates = opencode.filter((release) => release.version === '0.2.1')
    expect(duplicates).toHaveLength(1)
    expect(duplicates[0]?.tag).toBe('adapter-opencode-v0.2.1')
  })

  it('orders prereleases by semver', () => {
    const sources = createFixtureReleaseHistory({ coreVersions: ['0.2.0', '0.3.0-rc.1'] })
    const assembled = assembleReleaseHistory(sources)
    expect(assembled.core.map((release) => release.version)).toEqual(['0.3.0-rc.1', '0.2.0'])
  })

  it('ignores releases whose tags belong to another channel', () => {
    const sources = createFixtureReleaseHistory()
    const assembled = assembleReleaseHistory({
      core: [...sources.core, ...sources.desktop, ...sources.tui],
      desktop: [...sources.desktop, ...sources.core],
      tui: sources.tui,
      adapters: sources.adapters,
      legacyAdapters: sources.legacyAdapters,
    })
    expect(assembled.core.map((release) => release.tag)).toEqual(['v0.2.0', 'v0.1.0'])
    expect(assembled.desktop.map((release) => release.tag)).toEqual([
      'desktop-v0.2.0',
      'desktop-v0.1.0',
    ])
  })
})
