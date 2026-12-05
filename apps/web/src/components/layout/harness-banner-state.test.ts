import { describe, expect, it } from 'vitest'
import {
  harnessNeedsAttention,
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

  it('warns when any bound harness is unexpectedly offline', () => {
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

  it('still warns about an offline location with no paired harness record', () => {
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

describe('harnessNeedsAttention', () => {
  it('reacts to outdated or unexpectedly offline harnesses', () => {
    expect(harnessNeedsAttention([harness({ outdated: true })])).toBe(true)
    expect(harnessNeedsAttention([harness({ online: false })])).toBe(true)
    expect(harnessNeedsAttention([harness({ online: true })])).toBe(false)
  })

  it('ignores an expected-offline harness', () => {
    expect(harnessNeedsAttention([harness({ online: false, notifyWhenOffline: false })])).toBe(
      false
    )
  })
})
