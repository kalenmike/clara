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
  | 'harnessReachable'
>

export type HarnessBannerLocation = Pick<
  ClaraProjectLocation,
  'harnessID' | 'harnessLabel' | 'harnessHost' | 'online' | 'linked'
>

export type HarnessBanners = {
  /** Set when a harness bound to the Space is offline and still warns. */
  offline?: true
  /** Number of bound adapters that are connected but cannot reach their harness. */
  unreachableCount?: number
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
  // A stale or unresolved location is not a connection to the Space yet. Only
  // a location linked to a harness project makes that adapter part of the
  // Space's current surface.
  const linkedLocations = locations.filter((location) => location.linked)
  if (linkedLocations.length === 0) return {}

  const byHarnessID = new Map(harnesses.map((harness) => [harness.harnessID, harness]))
  const boundHarnessIDs = new Set(linkedLocations.map((location) => location.harnessID))
  const outdatedCount = harnesses.filter(
    (harness) => boundHarnessIDs.has(harness.harnessID) && harness.outdated === true
  ).length
  const unreachableIDs = new Set(
    harnesses
      .filter(
        (harness) =>
          boundHarnessIDs.has(harness.harnessID) &&
          harness.online === true &&
          harness.harnessReachable === false &&
          harness.notifyWhenOffline !== false
      )
      .map((harness) => harness.harnessID)
  )
  const offline = linkedLocations.some((location) => {
    if (location.online) return false
    return byHarnessID.get(location.harnessID)?.notifyWhenOffline !== false
  })

  return {
    ...(offline ? { offline: true as const } : {}),
    ...(unreachableIDs.size > 0 ? { unreachableCount: unreachableIDs.size } : {}),
    ...(outdatedCount > 0 ? { outdatedCount } : {}),
  }
}
