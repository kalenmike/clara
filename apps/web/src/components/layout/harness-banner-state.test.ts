import { describe, expect, it } from 'vitest'
import type { PanelHarnessLifecycle } from '@clara/shared-types'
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

function lifecycle(overrides: Partial<PanelHarnessLifecycle> = {}): PanelHarnessLifecycle {
  return {
    state: 'error',
    desired: 'running',
    since: '2026-12-06T00:00:00.000Z',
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

describe('lifecycle banner state', () => {
  it('keeps intentional Offline quiet even when offline warnings are enabled', () => {
    expect(
      spaceHarnessBanners(
        [
          harness({
            online: false,
            notifyWhenOffline: true,
            lifecycle: lifecycle({ state: 'offline', desired: 'stopped' }),
          }),
        ],
        [location({ online: false })]
      )
    ).toEqual({})
  })

  it('keeps Starting and Stopping quiet instead of reporting offline', () => {
    expect(
      spaceHarnessBanners(
        [
          harness({
            harnessID: 'starting',
            online: false,
            lifecycle: lifecycle({ state: 'starting' }),
          }),
          harness({
            harnessID: 'stopping',
            label: 'Pi',
            online: true,
            lifecycle: lifecycle({ state: 'stopping', desired: 'stopped' }),
          }),
        ],
        [
          location({ harnessID: 'starting', online: false }),
          location({ harnessID: 'stopping', harnessLabel: 'Pi', online: true }),
        ]
      )
    ).toEqual({})
  })

  it('notifies for stop failure and returned after stop even when offline warnings are muted', () => {
    for (const reason of ['stop_failed', 'returned_after_stop', 'start_failed'] as const) {
      const banners = spaceHarnessBanners(
        [
          harness({
            online: reason === 'returned_after_stop',
            notifyWhenOffline: false,
            lifecycle: lifecycle({
              state: 'error',
              desired:
                reason === 'returned_after_stop' || reason === 'stop_failed'
                  ? 'stopped'
                  : 'running',
              reason,
            }),
          }),
        ],
        [location({ online: reason === 'returned_after_stop' })]
      )
      expect(banners.offline?.detail).toContain('OpenCode adapter error:')
      expect(banners.offline?.detail).toMatch(
        /stop command failed|connected again|start command failed/
      )
      expect(banners.unreachableCount).toBeUndefined()
    }
  })

  it('reports connection loss as an error with its reason', () => {
    const banners = spaceHarnessBanners(
      [
        harness({
          online: false,
          notifyWhenOffline: false,
          lifecycle: lifecycle({
            state: 'error',
            reason: 'connection_lost',
          }),
        }),
      ],
      [location({ online: false })]
    )
    expect(banners.offline?.detail).toContain('disconnected while it should be running')
  })

  it('counts lifecycle harness_unreachable as an unreachable error even when muted', () => {
    const banners = spaceHarnessBanners(
      [
        harness({
          online: true,
          harnessReachable: false,
          notifyWhenOffline: false,
          lifecycle: lifecycle({
            state: 'error',
            reason: 'harness_unreachable',
          }),
        }),
      ],
      [location({ online: true })]
    )
    expect(banners).toEqual({ unreachableCount: 1 })
  })

  it('uses the lifecycle transition timestamp in the diagnosis key', () => {
    const base = harness({
      online: false,
      lifecycle: lifecycle({ state: 'error', reason: 'start_failed' }),
    })
    const first = spaceHarnessBanners([base], [location({ online: false })])
    const next = spaceHarnessBanners(
      [
        {
          ...base,
          lifecycle: lifecycle({
            state: 'error',
            reason: 'start_failed',
            since: '2026-12-06T00:05:00.000Z',
          }),
        },
      ],
      [location({ online: false })]
    )
    expect(first.offline?.key).toBeTruthy()
    expect(next.offline?.key).not.toBe(first.offline?.key)
  })

  it('keeps a lifecycle Online harness quiet even when a stale location says offline', () => {
    expect(
      spaceHarnessBanners(
        [harness({ online: true, lifecycle: lifecycle({ state: 'online' }) })],
        [location({ online: false })]
      )
    ).toEqual({})
  })
})
