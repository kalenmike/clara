import { describe, expect, it } from 'vitest'
import { harnessBanners, type HarnessBannerHarness } from './harness-banner-state.ts'

function harness(overrides: Partial<HarnessBannerHarness> = {}): HarnessBannerHarness {
  return {
    label: 'OpenCode',
    kind: 'opencode',
    online: true,
    ...overrides,
  }
}

describe('harnessBanners', () => {
  it('names the empty state instead of an offline list', () => {
    expect(harnessBanners([])).toEqual({
      offline: 'No harness is paired yet. Add an adapter in the hub panel.',
    })
  })

  it('keeps the offline line about reachability', () => {
    const banners = harnessBanners([
      harness({
        online: false,
        host: { hostname: 'build-box', platform: 'linux', arch: 'x64' },
        outdated: true,
        protocolVersion: 1,
        requiredProtocolVersion: 2,
      }),
    ])
    expect(banners.offline).toBe('Offline: OpenCode · build-box.')
    expect(banners.offline).not.toContain('protocol')
    expect(banners.outdated?.message).toBe('OpenCode · build-box reports protocol 1 (needs 2).')
  })

  it('does not call a partially offline set unavailable', () => {
    const banners = harnessBanners([
      harness({ label: 'Local', online: true }),
      harness({ label: 'Remote', online: false, host: { hostname: 'nuc' } }),
    ])
    expect(banners.offline).toBeUndefined()
    expect(banners.outdated).toBeUndefined()
  })

  it('names the outdated adapter and its upgrade command', () => {
    const banners = harnessBanners([
      harness({
        host: { hostname: 'build-box' },
        outdated: true,
        protocolVersion: 1,
        requiredProtocolVersion: 2,
      }),
      harness({
        label: 'Claude',
        kind: 'claude',
        outdated: false,
        protocolVersion: 2,
        requiredProtocolVersion: 2,
      }),
    ])
    expect(banners.outdated).toEqual({
      message: 'OpenCode · build-box reports protocol 1 (needs 2).',
      commands: ['clara adapter upgrade opencode'],
    })
  })

  it('reads an unknown recorded protocol as unknown and dedupes commands', () => {
    const banners = harnessBanners([
      harness({ label: 'One', outdated: true, requiredProtocolVersion: 2 }),
      harness({ label: 'Two', outdated: true, requiredProtocolVersion: 2 }),
    ])
    expect(banners.outdated).toEqual({
      message: 'One reports protocol unknown (needs 2); Two reports protocol unknown (needs 2).',
      commands: ['clara adapter upgrade opencode'],
    })
  })
})
