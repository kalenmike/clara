import { describe, expect, it } from 'vitest'
import {
  spaceHarnessBanners,
  type HarnessBannerHarness,
  type HarnessBannerLocation,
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
    expect(
      spaceHarnessBanners(
        [
          harness({ harnessID: 'harness-a', online: true }),
          harness({ harnessID: 'harness-b', label: 'Other', online: false }),
        ],
        [location(), location({ harnessID: 'harness-b', online: false })]
      )
    ).toEqual({ offline: true })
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
    expect(
      spaceHarnessBanners(
        [harness({ online: false, harnessReachable: false })],
        [location({ online: false })]
      )
    ).toEqual({ offline: true })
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
    expect(spaceHarnessBanners([], [location({ online: false })])).toEqual({ offline: true })
  })

  it('reports both problems without naming adapters', () => {
    expect(
      spaceHarnessBanners(
        [harness({ online: false, outdated: true })],
        [location({ online: false })]
      )
    ).toEqual({ offline: true, outdatedCount: 1 })
  })
})
