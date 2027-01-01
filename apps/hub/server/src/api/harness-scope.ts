import type { ApiDependencies } from './context.ts'
import { ApiRequestError } from './context.ts'
import { fillDeviceLocations } from './space-devices.ts'
import { refreshScopeLocations, syncSpace } from './space-service.ts'
import { isThreadDeletionPending } from '../threads/pending-deletion.ts'

export type HarnessProjectGroup = {
  harnessID: string
  projectIDs: string[]
}

/** Require an explicitly requested harness to still be paired. */
export function requireHarness(deps: ApiDependencies, harnessID: string): string {
  if (!deps.harness.connection(harnessID)) {
    throw new ApiRequestError(404, 'harness_missing', 'That harness is no longer paired')
  }
  return harnessID
}

/**
 * Context-free routes must name a harness. There is no hub-wide default.
 */
export function requireHarnessContext(deps: ApiDependencies, harnessID?: string): string {
  if (!deps.canAccess()) {
    throw new ApiRequestError(403, 'disabled', 'Harness access is disabled by an admin setting')
  }
  if (!deps.harness.configured) {
    throw new ApiRequestError(
      503,
      'harness_unconfigured',
      'No harness adapter is configured. Add one in the hub panel.'
    )
  }
  if (!harnessID) {
    throw new ApiRequestError(
      409,
      'harness_required',
      'Name a paired harness for this request. Clara does not choose one for you.',
      { harnessIDs: deps.harness.list().map((connection) => connection.harnessId) }
    )
  }
  return requireHarness(deps, harnessID)
}

export type ThreadTarget = {
  /** The hub-owned public ID the client uses. */
  publicID: string
  /** The paired harness that owns the thread. */
  harnessID: string
  /** The adapter's own session/thread ID. */
  harnessThreadID: string
}

/**
 * Resolve a public thread ID to the harness pair used for adapter calls.
 * Clients only ever see the public ID; every route that forwards to an adapter
 * translates here first.
 */
export function resolveThreadTarget(deps: ApiDependencies, publicID: string): ThreadTarget {
  const target = deps.harness.metadata.threadForPublicId(publicID)
  if (!target || isThreadDeletionPending(deps.harness.metadata, publicID)) {
    throw new ApiRequestError(404, 'thread_unknown', 'That thread is not known to this hub.', {
      threadID: publicID,
    })
  }
  requireHarness(deps, target.harnessID)
  return {
    publicID,
    harnessID: target.harnessID,
    harnessThreadID: target.threadID,
  }
}

/**
 * Resolve a directory-scoped request. An explicit harness wins, otherwise the
 * directory must match exactly one location. Ambiguity is an error instead of
 * a guess: the same path can exist on two machines.
 */
export function resolveHarnessForDirectory(
  deps: ApiDependencies,
  directory: string | undefined,
  explicitHarnessID?: string
): string {
  if (explicitHarnessID) return requireHarness(deps, explicitHarnessID)
  if (!directory) {
    throw new ApiRequestError(
      409,
      'harness_required',
      'Name a paired harness for this request. Clara does not choose one for you.',
      { harnessIDs: deps.harness.list().map((connection) => connection.harnessId) }
    )
  }

  const harnessIDs = [
    ...new Set(
      deps.harness.spaces.locationsForDirectory(directory).map((location) => location.harnessID)
    ),
  ]
  if (harnessIDs.length === 1) return requireHarness(deps, harnessIDs[0])

  if (harnessIDs.length > 1) {
    throw new ApiRequestError(
      409,
      'harness_ambiguous',
      'That directory exists on more than one harness. Choose a harness.',
      { harnessIDs }
    )
  }
  throw new ApiRequestError(
    409,
    'harness_required',
    'That directory is not linked to a paired harness. Choose a harness.',
    { harnessIDs: deps.harness.list().map((connection) => connection.harnessId) }
  )
}

export type SpaceProjectScope = {
  spaceID?: string
  projectID?: string
}

/**
 * Every harness project record linked to a scope, grouped by harness. Passing a
 * space fans out across all of its projects; passing a project narrows to that
 * project. Links are refreshed before use because a harness can re-key a project
 * after a VCS change. If nothing is linked yet, resolve the space once and retry
 * so a newly paired harness does not look empty.
 */
export async function resolveHarnessProjectGroups(
  deps: ApiDependencies,
  scope: SpaceProjectScope,
  signal: AbortSignal,
  refresh: 'probe' | 'none' = 'probe'
): Promise<HarnessProjectGroup[]> {
  if (refresh === 'probe') {
    await refreshScopeLocations(deps, scope, signal, 'probe')
    if (scope.spaceID) {
      // A harness newly paired on a known device is bound in the background; it
      // shows up on the next read instead of delaying this one.
      void fillDeviceLocations(deps, scope.spaceID, AbortSignal.timeout(20_000)).catch(
        () => undefined
      )
    }
  }
  const direct = projectGroups(deps, scope)
  if (direct.length > 0) return direct
  const spaceID =
    scope.spaceID ??
    (scope.projectID ? deps.harness.spaces.projectState(scope.projectID)?.spaceID : undefined)
  if (!spaceID || !deps.harness.spaces.get(spaceID)) return []
  await syncSpace(deps, spaceID, signal).catch(() => undefined)
  return projectGroups(deps, scope)
}

function projectGroups(deps: ApiDependencies, scope: SpaceProjectScope): HarnessProjectGroup[] {
  const groups = new Map<string, string[]>()
  const links = scope.projectID
    ? deps.harness.spaces.linksForProject(scope.projectID)
    : scope.spaceID
      ? deps.harness.spaces.linksForSpace(scope.spaceID)
      : []
  for (const link of links) {
    const current = groups.get(link.harness_id) ?? []
    if (!current.includes(link.harness_project_id)) current.push(link.harness_project_id)
    groups.set(link.harness_id, current)
  }
  return [...groups].map(([harnessID, projectIDs]) => ({ harnessID, projectIDs }))
}
