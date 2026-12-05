import type { ClaraHarnessConnection, ClaraProjectLocation } from '@clara/api-contract'

export type HarnessBannerHarness = Pick<
  ClaraHarnessConnection,
  | 'harnessID'
  | 'label'
  | 'kind'
  | 'online'
  | 'outdated'
  | 'protocolVersion'
  | 'requiredProtocolVersion'
  | 'host'
  | 'notifyWhenOffline'
>

export type HarnessBannerLocation = Pick<
  ClaraProjectLocation,
  'harnessID' | 'harnessLabel' | 'harnessHost' | 'online'
>

export type HarnessBanners = {
  /** Set when a harness bound to the Space is offline and still warns. */
  offline?: true
  /** Number of adapters bound to the Space that are behind the protocol. */
  outdatedCount?: number
}

/**
 * The web shell only names the Space's own problem. Harness and protocol
 * details stay in the hub panel, where the adapter can be inspected and fixed.
 * Muted harnesses keep their addressable state but never raise a reachability
 * warning; protocol warnings still apply.
 */
export function spaceHarnessBanners(
  harnesses: readonly HarnessBannerHarness[],
  locations: readonly HarnessBannerLocation[]
): HarnessBanners {
  if (locations.length === 0) return {}

  const byHarnessID = new Map(harnesses.map((harness) => [harness.harnessID, harness]))
  const boundHarnessIDs = new Set(locations.map((location) => location.harnessID))
  const outdatedCount = harnesses.filter(
    (harness) => boundHarnessIDs.has(harness.harnessID) && harness.outdated === true
  ).length
  const offline = locations.some((location) => {
    if (location.online) return false
    return byHarnessID.get(location.harnessID)?.notifyWhenOffline !== false
  })

  return {
    ...(offline ? { offline: true as const } : {}),
    ...(outdatedCount > 0 ? { outdatedCount } : {}),
  }
}

/** A paired harness needs attention when it is outdated or unexpectedly off. */
export function harnessNeedsAttention(
  harnesses: readonly Pick<HarnessBannerHarness, 'online' | 'outdated' | 'notifyWhenOffline'>[]
): boolean {
  return harnesses.some(
    (harness) =>
      harness.outdated === true || (!harness.online && harness.notifyWhenOffline !== false)
  )
}
