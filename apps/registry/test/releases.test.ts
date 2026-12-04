import { describe, expect, it } from 'vitest'
import { fetchLatestReleaseTag, fetchRelease, versionFromTag } from '../src/releases.ts'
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

describe('GitHub release helpers', () => {
  it('resolves the newest published tag and skips drafts', async () => {
    const tag = await fetchLatestReleaseTag({
      repo: 'kalenmike/clara',
      prefix: 'desktop-v',
      fetchImpl,
    })
    expect(tag).toBe('desktop-v0.2.0')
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
