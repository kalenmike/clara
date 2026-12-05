import { describe, expect, it } from 'vitest'
import { createFixtureReleaseHistory } from '../src/fixtures.ts'
import {
  adapterReleaseFromKind,
  adapterReleasesFromLegacy,
  latestStableRelease,
} from '../src/materials.ts'
import {
  adapterTagPrefix,
  fetchLatestReleaseTag,
  fetchRelease,
  fetchReleases,
  sortReleasesByVersionDescending,
  versionFromAdapterTag,
  versionFromTag,
} from '../src/releases.ts'
import type { FetchLike } from '../src/releases.ts'

const releases = [
  {
    tag_name: 'desktop-v0.1.0',
    draft: false,
    prerelease: false,
    published_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    tag_name: 'desktop-v0.2.0',
    draft: false,
    prerelease: false,
    published_at: '2026-02-01T00:00:00Z',
    created_at: '2026-01-15T00:00:00Z',
  },
  {
    tag_name: 'desktop-v0.3.0',
    draft: true,
    prerelease: false,
    published_at: '2026-03-01T00:00:00Z',
    created_at: '2026-03-01T00:00:00Z',
  },
]

const fetchImpl: FetchLike = async (input) => {
  const url = String(input)
  if (url.includes('/releases?')) return Response.json(releases)
  if (url.includes('/releases/tags/desktop-v0.2.0')) {
    return Response.json({
      tag_name: 'desktop-v0.2.0',
      published_at: '2026-02-01T00:00:00Z',
      assets: [
        {
          name: 'Clara_0.2.0_aarch64.dmg',
          size: 123,
          digest: `sha256:${'a'.repeat(64)}`,
          browser_download_url:
            'https://github.com/kalenmike/clara/releases/download/desktop-v0.2.0/Clara_0.2.0_aarch64.dmg',
        },
      ],
    })
  }
  return new Response('not found', { status: 404 })
}

const historyReleases = [
  {
    tag_name: 'adapter-opencode-v0.2.1',
    draft: false,
    prerelease: false,
    published_at: '2026-01-01T00:00:00Z',
    assets: [
      {
        name: 'clara-adapter-opencode-v0.2.1-linux-x64.tar.gz',
        size: 123,
        digest: `sha256:${'b'.repeat(64)}`,
        browser_download_url:
          'https://github.com/kalenmike/clara/releases/download/adapter-opencode-v0.2.1/clara-adapter-opencode-v0.2.1-linux-x64.tar.gz',
      },
    ],
  },
  {
    tag_name: 'adapter-opencode-v0.3.0-rc.1',
    draft: false,
    prerelease: true,
    published_at: '2026-02-01T00:00:00Z',
    assets: [],
  },
  {
    tag_name: 'adapter-opencode-v0.2.0',
    draft: false,
    prerelease: false,
    published_at: '2026-03-01T00:00:00Z',
    assets: [],
  },
  {
    tag_name: 'adapter-opencode-v9.0.0',
    draft: true,
    prerelease: false,
    published_at: '2026-04-01T00:00:00Z',
    assets: [],
  },
  {
    tag_name: 'adapters-v0.1.0',
    draft: false,
    prerelease: false,
    published_at: '2026-05-01T00:00:00Z',
    assets: [],
  },
]

const historyFetchImpl: FetchLike = async (input) => {
  const url = String(input)
  if (url.includes('/releases?')) return Response.json(historyReleases)
  return new Response('not found', { status: 404 })
}

describe('GitHub release helpers', () => {
  it('resolves the newest published tag and skips drafts', async () => {
    const tag = await fetchLatestReleaseTag({
      repo: 'kalenmike/clara',
      prefix: 'desktop-v',
      fetchImpl,
    })
    expect(tag).toBe('desktop-v0.2.0')
  })

  it('keeps latest on stable releases when a prerelease is newer', async () => {
    const entries = [
      {
        tag_name: 'v0.3.0-rc.1',
        draft: false,
        prerelease: true,
        published_at: '2026-03-01T00:00:00Z',
      },
      {
        tag_name: 'v0.2.0',
        draft: false,
        prerelease: false,
        published_at: '2026-01-01T00:00:00Z',
      },
      {
        tag_name: 'v0.2.1',
        draft: false,
        prerelease: false,
        published_at: '2026-02-01T00:00:00Z',
      },
    ]
    const fetchImpl: FetchLike = async () => Response.json(entries)
    const tag = await fetchLatestReleaseTag({
      repo: 'kalenmike/clara',
      prefix: 'v',
      fetchImpl,
    })
    expect(tag).toBe('v0.2.1')
  })

  it('reads release assets and their metadata', async () => {
    const release = await fetchRelease({
      repo: 'kalenmike/clara',
      tag: 'desktop-v0.2.0',
      fetchImpl,
    })
    expect(release.tag).toBe('desktop-v0.2.0')
    expect(release.assets[0]?.digest).toBe(`sha256:${'a'.repeat(64)}`)
    expect(release.assets[0]?.size).toBe(123)
  })

  it('derives versions from every tag prefix', () => {
    expect(versionFromTag('v0.2.0')).toBe('0.2.0')
    expect(versionFromTag('desktop-v0.2.0')).toBe('0.2.0')
    expect(versionFromTag('adapters-v0.1.0-dev+abc1234')).toBe('0.1.0-dev+abc1234')
  })
})

describe('per-kind adapter tags', () => {
  it('derives a version only from the matching kind prefix', () => {
    for (const kind of ['opencode', 'claude', 'pi'] as const) {
      expect(adapterTagPrefix(kind)).toBe(`adapter-${kind}-v`)
      expect(versionFromAdapterTag(kind, `adapter-${kind}-v1.2.3`)).toBe('1.2.3')
      expect(versionFromAdapterTag(kind, `adapter-${kind}-v0.2.1-rc.1`)).toBe('0.2.1-rc.1')
      expect(versionFromAdapterTag(kind, `adapter-${kind}-v`)).toBeUndefined()
    }
    expect(versionFromAdapterTag('opencode', 'adapter-claude-v0.3.0')).toBeUndefined()
    expect(versionFromAdapterTag('opencode', 'adapters-v0.1.0')).toBeUndefined()
    expect(versionFromTag('adapters-v0.1.0')).toBe('0.1.0')
  })
})

describe('release history discovery', () => {
  it('fetches every non-draft release, including prereleases', async () => {
    const releases = await fetchReleases({
      repo: 'kalenmike/clara',
      prefix: 'adapter-opencode-v',
      fetchImpl: historyFetchImpl,
    })
    expect(releases.map((release) => release.tag)).toEqual([
      'adapter-opencode-v0.2.1',
      'adapter-opencode-v0.3.0-rc.1',
      'adapter-opencode-v0.2.0',
    ])
    expect(releases[0]?.assets[0]?.digest).toBe(`sha256:${'b'.repeat(64)}`)
  })

  it('sorts history by semantic version instead of publish time', async () => {
    const releases = await fetchReleases({
      repo: 'kalenmike/clara',
      prefix: 'adapter-opencode-v',
      fetchImpl: historyFetchImpl,
    })
    const sorted = sortReleasesByVersionDescending(releases, (release) =>
      versionFromAdapterTag('opencode', release.tag)
    )
    expect(sorted.map((release) => release.tag)).toEqual([
      'adapter-opencode-v0.3.0-rc.1',
      'adapter-opencode-v0.2.1',
      'adapter-opencode-v0.2.0',
    ])
  })

  it('pages through release lists', async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      tag_name: `v0.${index}.0`,
      draft: false,
      prerelease: false,
      published_at: '2026-01-01T00:00:00Z',
    }))
    const secondPage = [
      {
        tag_name: 'v1.0.0',
        draft: false,
        prerelease: false,
        published_at: '2026-02-01T00:00:00Z',
      },
    ]
    const pages: string[] = []
    const fetchImpl: FetchLike = async (input) => {
      const url = new URL(String(input))
      const page = url.searchParams.get('page') ?? ''
      pages.push(page)
      return Response.json(page === '1' ? firstPage : secondPage)
    }
    const releases = await fetchReleases({
      repo: 'kalenmike/clara',
      prefix: 'v',
      fetchImpl,
    })
    expect(pages).toEqual(['1', '2'])
    expect(releases).toHaveLength(101)
    expect(releases.at(-1)?.tag).toBe('v1.0.0')
  })
})

describe('legacy adapter history', () => {
  it('splits a legacy bundle into one release per kind', () => {
    const history = createFixtureReleaseHistory()
    const legacy = history.legacyAdapters.flatMap((release) =>
      adapterReleasesFromLegacy(release, ['opencode', 'claude', 'pi'])
    )
    expect(legacy.map((release) => release.tag)).toEqual([
      'adapters-v0.1.0',
      'adapters-v0.1.0',
      'adapters-v0.1.0',
    ])
    expect(legacy.map((release) => Object.keys(release.adapters))).toEqual([
      ['opencode'],
      ['claude'],
      ['pi'],
    ])
  })

  it('merges legacy versions into the per-kind history', () => {
    const history = createFixtureReleaseHistory()
    const legacy = history.legacyAdapters.flatMap((release) =>
      adapterReleasesFromLegacy(release, ['opencode', 'claude', 'pi'])
    )
    const opencode = history.adapters.opencode!.map((release) =>
      adapterReleaseFromKind(release, 'opencode')
    )
    expect(opencode.map((release) => release.tag)).toEqual([
      'adapter-opencode-v0.2.0',
      'adapter-opencode-v0.2.1',
    ])
    expect(opencode[0]?.adapters.claude).toBeUndefined()
    expect(Object.keys(opencode[0]?.adapters.opencode ?? {})).toHaveLength(8)

    const merged = [...legacy.filter((release) => release.adapters.opencode), ...opencode]
    expect(merged.map((release) => release.version).sort()).toEqual(['0.1.0', '0.2.0', '0.2.1'])
    expect(latestStableRelease(merged)?.version).toBe('0.2.1')
  })

  it('picks the newest stable version and falls back to a prerelease', () => {
    expect(latestStableRelease([{ version: '0.3.0-rc.1' }, { version: '0.2.0' }])?.version).toBe(
      '0.2.0'
    )
    expect(latestStableRelease([{ version: '0.3.0-rc.1' }])?.version).toBe('0.3.0-rc.1')
    expect(latestStableRelease([])).toBeUndefined()
  })
})

describe('fixture history', () => {
  it('keeps deterministic per-kind versions and a legacy bundle', () => {
    const first = createFixtureReleaseHistory()
    const second = createFixtureReleaseHistory()
    expect(first.adapters.opencode?.map((release) => release.tag)).toEqual([
      'adapter-opencode-v0.2.0',
      'adapter-opencode-v0.2.1',
    ])
    expect(first.adapters.claude?.[0]?.tag).toBe('adapter-claude-v0.3.0')
    expect(first.adapters.pi?.[0]?.tag).toBe('adapter-pi-v0.1.1')
    expect(first.legacyAdapters[0]?.tag).toBe('adapters-v0.1.0')
    expect(first.core[0]?.assets[0]?.digest).toBe(second.core[0]?.assets[0]?.digest)
  })
})
