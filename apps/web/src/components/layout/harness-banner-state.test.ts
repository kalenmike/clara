import { describe, expect, it } from 'vitest'
import {
  spaceHarnessBanners,
  type HarnessBannerHarness,
  type HarnessBannerLocation,
  type HarnessBanners,
} from './harness-banner-state.ts'

function harness(overrides: Partial<HarnessBannerHarness> = {}): HarnessBannerHarness {
  return {
    harnessID: 'harness-a',
    label: 'OpenCode',
    kind: 'opencode',
    online: true,
    ...overrides,
  }
}

function location(overrides: Partial<HarnessBannerLocation> = {}): HarnessBannerLocation {
  return {
    harnessID: 'harness-a',
    harnessLabel: 'OpenCode',
    online: true,
    linked: true,
    ...overrides,
  }
}

function detail(banners: HarnessBanners): string | undefined {
  return banners.offline?.detail
}

describe('spaceHarnessBanners', () => {
  it('shows nothing when the Space has no locations', () => {
    expect(spaceHarnessBanners([harness({ outdated: true })], [])).toEqual({})
  })

  it('ignores an outdated harness that is not bound to the Space', () => {
    expect(
      spaceHarnessBanners(
        [
          harness({ harnessID: 'harness-a', outdated: false }),
          harness({ harnessID: 'harness-b', label: 'Other', outdated: true }),
        ],
        [location()]
      )
    ).toEqual({})
  })

  it('counts outdated harnesses bound to the Space', () => {
    expect(
      spaceHarnessBanners(
        [
          harness({ harnessID: 'harness-a', outdated: true }),
          harness({ harnessID: 'harness-b', label: 'Other', outdated: true }),
          harness({ harnessID: 'harness-c', label: 'Current', outdated: false }),
        ],
        [location(), location({ harnessID: 'harness-b' }), location({ harnessID: 'harness-c' })]
      )
    ).toEqual({ outdatedCount: 2 })
  })

  it('warns when any linked harness is unexpectedly offline', () => {
    const banners = spaceHarnessBanners(
      [
        harness({ harnessID: 'harness-a', online: true }),
        harness({ harnessID: 'harness-b', label: 'Other', online: false }),
      ],
      [location(), location({ harnessID: 'harness-b', online: false })]
    )
    expect(detail(banners)).toBe('Other adapter is offline.')
    expect(banners.offline?.key).toBeTruthy()
  })

  it('keeps an expected-offline harness quiet', () => {
    expect(
      spaceHarnessBanners(
        [harness({ online: false, notifyWhenOffline: false })],
        [location({ online: false })]
      )
    ).toEqual({})
  })

  it('counts a bound harness that is online but unreachable', () => {
    expect(spaceHarnessBanners([harness({ harnessReachable: false })], [location()])).toEqual({
      unreachableCount: 1,
    })
  })

  it('keeps a muted unreachable harness quiet', () => {
    expect(
      spaceHarnessBanners(
        [harness({ harnessReachable: false, notifyWhenOffline: false })],
        [location()]
      )
    ).toEqual({})
  })

  it('ignores an unreachable harness that is not bound to the Space', () => {
    expect(
      spaceHarnessBanners(
        [harness({ harnessID: 'harness-b', harnessReachable: false })],
        [location()]
      )
    ).toEqual({})
  })

  it('does not count a stale unreachable flag on an offline bound harness', () => {
    const banners = spaceHarnessBanners(
      [harness({ online: false, harnessReachable: false })],
      [location({ online: false })]
    )
    expect(banners).toMatchObject({
      offline: { detail: 'OpenCode adapter is offline.' },
    })
    expect(banners.unreachableCount).toBeUndefined()
  })

  it('ignores an unresolved location even when its harness is outdated', () => {
    expect(
      spaceHarnessBanners(
        [harness({ online: false, outdated: true })],
        [location({ online: false, linked: false })]
      )
    ).toEqual({})
  })

  it('still warns about a linked offline location with no paired harness record', () => {
    const banners = spaceHarnessBanners([], [location({ online: false })])
    expect(detail(banners)).toBe('OpenCode adapter is offline.')
  })

  it('reports both problems without losing the offline diagnosis', () => {
    const banners = spaceHarnessBanners(
      [harness({ online: false, outdated: true })],
      [location({ online: false })]
    )
    expect(banners).toMatchObject({
      offline: { detail: 'OpenCode adapter is offline.' },
      outdatedCount: 1,
    })
  })

  it('ignores repeated locations for the same offline adapter', () => {
    const banners = spaceHarnessBanners(
      [harness({ harnessID: 'harness-a', label: 'OpenCode', online: false })],
      [location({ online: false }), location({ online: false })]
    )
    expect(detail(banners)).toBe('OpenCode adapter is offline.')
  })
})

describe('offline diagnosis', () => {
  it('names the device when every paired adapter on it is offline', () => {
    const banners = spaceHarnessBanners(
      [
        harness({
          harnessID: 'harness-a',
          hostID: 'host-a',
          host: { hostname: 'Build box' },
          online: false,
        }),
        harness({
          harnessID: 'harness-b',
          label: 'Pi',
          hostID: 'host-a',
          host: { hostname: 'Build box' },
          online: false,
        }),
      ],
      [location({ harnessID: 'harness-a', hostID: 'host-a', online: false })]
    )
    expect(detail(banners)).toBe('Build box is offline.')
  })

  it('names the single offline adapter when another adapter on the device is online', () => {
    const banners = spaceHarnessBanners(
      [
        harness({
          harnessID: 'harness-a',
          hostID: 'host-a',
          host: { hostname: 'Build box' },
          online: false,
        }),
        harness({
          harnessID: 'harness-b',
          label: 'Pi',
          hostID: 'host-a',
          host: { hostname: 'Build box' },
          online: true,
        }),
      ],
      [location({ harnessID: 'harness-a', hostID: 'host-a', online: false })]
    )
    expect(detail(banners)).toBe('OpenCode adapter is offline on Build box.')
  })

  it('counts several offline adapters on an online device', () => {
    const banners = spaceHarnessBanners(
      [
        harness({
          harnessID: 'harness-a',
          hostID: 'host-a',
          host: { hostname: 'Build box' },
          online: false,
        }),
        harness({
          harnessID: 'harness-b',
          label: 'Pi',
          hostID: 'host-a',
          host: { hostname: 'Build box' },
          online: false,
        }),
        harness({
          harnessID: 'harness-c',
          label: 'Claude Code',
          hostID: 'host-a',
          host: { hostname: 'Build box' },
          online: true,
        }),
      ],
      [
        location({ harnessID: 'harness-a', hostID: 'host-a', online: false }),
        location({ harnessID: 'harness-b', hostID: 'host-a', online: false }),
      ]
    )
    expect(detail(banners)).toBe('2 adapters are offline on Build box.')
  })

  it('summarizes two whole devices by name and three or more by count', () => {
    const both = spaceHarnessBanners(
      [
        harness({
          harnessID: 'harness-a',
          hostID: 'host-a',
          host: { hostname: 'Build box' },
          online: false,
        }),
        harness({
          harnessID: 'harness-b',
          label: 'Pi',
          hostID: 'host-b',
          host: { hostname: 'Laptop' },
          online: false,
        }),
      ],
      [
        location({ harnessID: 'harness-a', hostID: 'host-a', online: false }),
        location({ harnessID: 'harness-b', hostID: 'host-b', online: false }),
      ]
    )
    expect(detail(both)).toBe('Build box and Laptop are offline.')

    const three = spaceHarnessBanners(
      [
        harness({
          harnessID: 'harness-a',
          hostID: 'host-a',
          host: { hostname: 'Build box' },
          online: false,
        }),
        harness({
          harnessID: 'harness-b',
          hostID: 'host-b',
          host: { hostname: 'Laptop' },
          online: false,
        }),
        harness({
          harnessID: 'harness-c',
          hostID: 'host-c',
          host: { hostname: 'Desktop' },
          online: false,
        }),
      ],
      [
        location({ harnessID: 'harness-a', hostID: 'host-a', online: false }),
        location({ harnessID: 'harness-b', hostID: 'host-b', online: false }),
        location({ harnessID: 'harness-c', hostID: 'host-c', online: false }),
      ]
    )
    expect(detail(three)).toBe('3 devices are offline.')
  })

  it('combines a whole offline device with a partial adapter problem', () => {
    const banners = spaceHarnessBanners(
      [
        harness({
          harnessID: 'harness-a',
          hostID: 'host-a',
          host: { hostname: 'Build box' },
          online: false,
        }),
        harness({
          harnessID: 'harness-b',
          hostID: 'host-b',
          host: { hostname: 'Laptop' },
          online: false,
        }),
        harness({
          harnessID: 'harness-c',
          label: 'Pi',
          hostID: 'host-b',
          host: { hostname: 'Laptop' },
          online: true,
        }),
      ],
      [
        location({ harnessID: 'harness-a', hostID: 'host-a', online: false }),
        location({ harnessID: 'harness-b', hostID: 'host-b', online: false }),
      ]
    )
    expect(detail(banners)).toBe('Build box is offline. OpenCode adapter is offline on Laptop.')
  })

  it('summarizes adapter problems across more than two online devices', () => {
    const harnesses: HarnessBannerHarness[] = []
    const locations: HarnessBannerLocation[] = []
    for (const suffix of ['a', 'b', 'c']) {
      harnesses.push(
        harness({
          harnessID: `harness-${suffix}`,
          hostID: `host-${suffix}`,
          host: { hostname: `Box ${suffix.toUpperCase()}` },
          online: false,
        }),
        harness({
          harnessID: `online-${suffix}`,
          label: 'Pi',
          hostID: `host-${suffix}`,
          host: { hostname: `Box ${suffix.toUpperCase()}` },
          online: true,
        })
      )
      locations.push(
        location({
          harnessID: `harness-${suffix}`,
          hostID: `host-${suffix}`,
          online: false,
        })
      )
    }

    expect(detail(spaceHarnessBanners(harnesses, locations))).toBe(
      '3 adapters are offline on 3 devices.'
    )
  })

  it('does not claim a whole device is offline without a device ID', () => {
    const banners = spaceHarnessBanners(
      [
        harness({
          harnessID: 'harness-a',
          host: { hostname: 'Build box' },
          online: false,
        }),
        harness({
          harnessID: 'harness-b',
          label: 'Pi',
          host: { hostname: 'Build box' },
          online: false,
        }),
      ],
      [location({ harnessID: 'harness-a', online: false })]
    )
    expect(detail(banners)).toBe('OpenCode adapter is offline on Build box.')
  })

  it('changes the diagnosis key when a partial problem becomes device-wide', () => {
    const adapters = [
      harness({
        harnessID: 'harness-a',
        hostID: 'host-a',
        host: { hostname: 'Build box' },
        online: false,
      }),
      harness({
        harnessID: 'harness-b',
        label: 'Pi',
        hostID: 'host-a',
        host: { hostname: 'Build box' },
        online: true,
      }),
    ]
    const locations = [location({ harnessID: 'harness-a', hostID: 'host-a', online: false })]
    const partial = spaceHarnessBanners(adapters, locations)
    const whole = spaceHarnessBanners([adapters[0], { ...adapters[1], online: false }], locations)

    expect(detail(partial)).toBe('OpenCode adapter is offline on Build box.')
    expect(detail(whole)).toBe('Build box is offline.')
    expect(whole.offline?.key).not.toBe(partial.offline?.key)
  })
})
