import type { ClaraHarnessConnection, ClaraProjectLocation } from '@clara/api-contract'
import { harnessHostSummary, type PanelHarnessLifecycle } from '@clara/shared-types'

export type HarnessBannerHarness = Pick<
  ClaraHarnessConnection,
  | 'hostID'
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
> & {
  /** Request-aware lifecycle, when the hub reports it; older hubs omit it. */
  lifecycle?: PanelHarnessLifecycle
}

export type HarnessBannerLocation = Pick<
  ClaraProjectLocation,
  'hostID' | 'harnessID' | 'harnessLabel' | 'harnessHost' | 'online' | 'linked'
>

export type HarnessOfflineIssue = {
  /** Changes with the diagnosis so the toast updates only when the problem does. */
  key: string
  /** Short description of what is offline, without the panel instruction. */
  detail: string
}

export type HarnessBanners = {
  /** Set when a harness bound to the Space is offline and still warns. */
  offline?: HarnessOfflineIssue
  /** Number of bound adapters that are connected but cannot reach their harness. */
  unreachableCount?: number
  /** Number of adapters bound to the Space that are behind the protocol. */
  outdatedCount?: number
}

type OfflineAdapter = {
  harnessID: string
  label: string
}

type OfflineGroup = {
  key: string
  name?: string
  adapters: OfflineAdapter[]
  wholeDevice: boolean
}

const LIFECYCLE_REASON_MESSAGES: Record<NonNullable<PanelHarnessLifecycle['reason']>, string> = {
  start_failed: 'The start command failed.',
  start_timeout: 'The adapter did not connect in time.',
  connection_lost: 'The adapter disconnected while it should be running.',
  stop_failed: 'The stop command failed.',
  stop_timeout: 'The adapter stayed connected after stopping.',
  returned_after_stop: 'The adapter connected again after it was stopped.',
  harness_unreachable: 'The adapter is connected but its harness did not answer.',
}

function lifecycleDetail(lifecycle: PanelHarnessLifecycle): string {
  const reason = lifecycle.reason ? LIFECYCLE_REASON_MESSAGES[lifecycle.reason] : undefined
  const message = lifecycle.message?.trim() || undefined
  if (reason && message && message !== reason) return `${reason} ${message}`
  return reason || message || 'The adapter reported an error.'
}

function trimmed(value: string | undefined): string | undefined {
  const result = value?.trim()
  return result || undefined
}

function adapterName(label: string): string {
  const value = label.trim()
  return /adapter$/i.test(value) ? value : `${value} adapter`
}

function hostName(
  harness: HarnessBannerHarness | undefined,
  location?: HarnessBannerLocation
): string | undefined {
  return (
    trimmed(harness?.host?.hostname) ??
    harnessHostSummary(harness?.host) ??
    harnessHostSummary(location?.harnessHost)
  )
}

function deviceName(hostID: string, harnesses: readonly HarnessBannerHarness[]): string {
  for (const harness of harnesses) {
    const hostname = trimmed(harness.host?.hostname)
    if (hostname) return hostname
  }
  for (const harness of harnesses) {
    const summary = harnessHostSummary(harness.host)
    if (summary) return summary
  }
  return hostID
}

function partialGroupSentence(group: OfflineGroup, suffix: string): string {
  if (group.adapters.length === 1) {
    return `${adapterName(group.adapters[0].label)} is offline${suffix}.`
  }
  return `${group.adapters.length} adapters are offline${suffix}.`
}

type AffectedOfflineAdapter = OfflineAdapter & { hostID?: string; hostName?: string }

function groupHarnessesByHost(
  harnesses: readonly HarnessBannerHarness[]
): Map<string, HarnessBannerHarness[]> {
  const grouped = new Map<string, HarnessBannerHarness[]>()
  for (const harness of harnesses) {
    const hostID = trimmed(harness.hostID)
    if (!hostID) continue
    const list = grouped.get(hostID) ?? []
    list.push(harness)
    grouped.set(hostID, list)
  }
  return grouped
}

function collectAffectedAdapters(
  linkedLocations: readonly HarnessBannerLocation[],
  byHarnessID: ReadonlyMap<string, HarnessBannerHarness>
): Map<string, AffectedOfflineAdapter> {
  const affected = new Map<string, AffectedOfflineAdapter>()
  for (const location of linkedLocations) {
    if (location.online) continue
    const harness = byHarnessID.get(location.harnessID)
    // Lifecycle entries are described by their own state so intentional
    // offline and transient transitions never look like connection failures.
    if (harness?.lifecycle) continue
    if (harness?.notifyWhenOffline === false) continue
    if (affected.has(location.harnessID)) continue
    affected.set(location.harnessID, {
      harnessID: location.harnessID,
      label: trimmed(harness?.label) ?? trimmed(location.harnessLabel) ?? location.harnessID,
      hostID: trimmed(harness?.hostID) ?? trimmed(location.hostID),
      hostName: hostName(harness, location),
    })
  }
  return affected
}

function groupOfflineAdapters(
  harnessesByHost: ReadonlyMap<string, readonly HarnessBannerHarness[]>,
  affected: ReadonlyMap<string, AffectedOfflineAdapter>
): OfflineGroup[] {
  const groups = new Map<string, OfflineGroup>()
  for (const adapter of affected.values()) {
    const hostID = adapter.hostID
    const pairedOnHost = hostID ? harnessesByHost.get(hostID) : undefined
    const groupKey = hostID ? `device:${hostID}` : `adapter:${adapter.harnessID}`
    const group = groups.get(groupKey) ?? {
      key: groupKey,
      name: hostID
        ? pairedOnHost
          ? deviceName(hostID, pairedOnHost)
          : (adapter.hostName ?? hostID)
        : adapter.hostName,
      adapters: [],
      wholeDevice: Boolean(hostID && pairedOnHost && !pairedOnHost.some((h) => h.online)),
    }
    group.adapters.push({ harnessID: adapter.harnessID, label: adapter.label })
    groups.set(groupKey, group)
  }
  return [...groups.values()].sort((left, right) => left.key.localeCompare(right.key))
}

function partialSuffix(group: OfflineGroup): string {
  if (!group.name) return ''
  if (group.adapters.length === 1 && group.name.trim() === group.adapters[0].label.trim()) {
    return ''
  }
  return ` on ${group.name}`
}

function wholeDevicesClause(groups: readonly OfflineGroup[]): string | undefined {
  if (groups.length === 1) return `${groups[0].name ?? 'A device'} is offline.`
  if (groups.length === 2) {
    return `${groups[0].name ?? 'A device'} and ${groups[1].name ?? 'a device'} are offline.`
  }
  if (groups.length > 2) return `${groups.length} devices are offline.`
  return undefined
}

function partialDevicesClause(groups: readonly OfflineGroup[]): string | undefined {
  if (groups.length === 1 || groups.length === 2) {
    return groups.map((group) => partialGroupSentence(group, partialSuffix(group))).join(' ')
  }
  if (groups.length > 2) {
    const adapters = groups.reduce((count, group) => count + group.adapters.length, 0)
    return `${adapters} adapters are offline on ${groups.length} devices.`
  }
  return undefined
}

function offlineDetail(groups: readonly OfflineGroup[]): string {
  return [
    wholeDevicesClause(groups.filter((group) => group.wholeDevice)),
    partialDevicesClause(groups.filter((group) => !group.wholeDevice)),
  ]
    .filter(Boolean)
    .join(' ')
}

function offlineKey(groups: readonly OfflineGroup[], detail: string): string {
  const diagnosis = groups
    .map(
      (group) =>
        `${group.key}:${
          group.wholeDevice
            ? 'offline'
            : group.adapters
                .map((adapter) => adapter.harnessID)
                .sort()
                .join(',')
        }`
    )
    .join('|')
  return `${diagnosis}|${detail}`
}

/**
 * Describe the Space's offline adapters without guessing. Only a device with
 * at least one paired adapter known to the hub can be called wholly offline;
 * an older hub without a device ID gets the adapter name instead.
 */
function offlineIssue(
  harnesses: readonly HarnessBannerHarness[],
  linkedLocations: readonly HarnessBannerLocation[],
  byHarnessID: ReadonlyMap<string, HarnessBannerHarness>
): HarnessOfflineIssue | undefined {
  const affected = collectAffectedAdapters(linkedLocations, byHarnessID)
  if (affected.size === 0) return undefined
  const groups = groupOfflineAdapters(groupHarnessesByHost(harnesses), affected)
  const detail = offlineDetail(groups)
  return { key: offlineKey(groups, detail), detail }
}

type LifecycleErrorIssue = {
  harnessID: string
  label: string
  key: string
}

function collectLifecycleErrors(
  linkedLocations: readonly HarnessBannerLocation[],
  byHarnessID: ReadonlyMap<string, HarnessBannerHarness>
): { issue: HarnessOfflineIssue; errors: LifecycleErrorIssue[] } | undefined {
  const seen = new Map<string, LifecycleErrorIssue>()
  const details: string[] = []

  for (const location of linkedLocations) {
    const harness = byHarnessID.get(location.harnessID)
    const lifecycle = harness?.lifecycle
    if (!harness || !lifecycle || lifecycle.state !== 'error') continue
    // Harness reachability has its own fixed banner and count.
    if (lifecycle.reason === 'harness_unreachable') continue
    if (seen.has(location.harnessID)) continue
    const label = trimmed(harness.label) ?? trimmed(location.harnessLabel) ?? location.harnessID
    const detail = lifecycleDetail(lifecycle)
    seen.set(location.harnessID, {
      harnessID: location.harnessID,
      label,
      key: `${location.harnessID}:${lifecycle.reason ?? ''}:${lifecycle.since}`,
    })
    details.push(`${label} adapter error: ${detail}`)
  }

  if (seen.size === 0) return undefined
  const errors = [...seen.values()]
  const detail = details.join(' ')
  return {
    issue: {
      key: `${errors.map((error) => error.key).join('|')}|${detail}`,
      detail,
    },
    errors,
  }
}

function combineOfflineIssues(
  offline: HarnessOfflineIssue | undefined,
  lifecycleError: HarnessOfflineIssue | undefined
): HarnessOfflineIssue | undefined {
  if (!offline) return lifecycleError
  if (!lifecycleError) return offline
  return {
    key: `${offline.key}|${lifecycleError.key}`,
    detail: `${offline.detail} ${lifecycleError.detail}`,
  }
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
      .filter((harness) => {
        if (!boundHarnessIDs.has(harness.harnessID)) return false
        if (harness.lifecycle) {
          return (
            harness.lifecycle.state === 'error' &&
            harness.lifecycle.reason === 'harness_unreachable'
          )
        }
        return (
          harness.online === true &&
          harness.harnessReachable === false &&
          harness.notifyWhenOffline !== false
        )
      })
      .map((harness) => harness.harnessID)
  )
  const offline = offlineIssue(harnesses, linkedLocations, byHarnessID)
  const lifecycleError = collectLifecycleErrors(linkedLocations, byHarnessID)?.issue
  const issue = combineOfflineIssues(offline, lifecycleError)

  return {
    ...(issue ? { offline: issue } : {}),
    ...(unreachableIDs.size > 0 ? { unreachableCount: unreachableIDs.size } : {}),
    ...(outdatedCount > 0 ? { outdatedCount } : {}),
  }
}
