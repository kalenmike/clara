import type {
  ClaraHarnessProject,
  ClaraLocation,
  ClaraSpaceHarnessResult,
} from '@clara/api-contract'
import type { HarnessConnection } from '../harness/types.ts'
import { repositoryKey } from '../spaces/repository-key.ts'
import {
  GLOBAL_HARNESS_PROJECT,
  type ProjectLocationState,
  type ProjectThread,
} from '../spaces/store.ts'
import { ApiRequestError, type ApiDependencies } from './context.ts'
import { forwardDtoTo, parseClaraLocation, parseHarnessProjects } from './dto.ts'
import { forwardResultTo, locationQuery, query } from './harness.ts'
import { deviceHarnessIDs } from './hosts.ts'

/** An adapter answers with this code when a folder does not exist. */
export const LOCATION_NOT_FOUND = 'LocationNotFoundError'

type Action = 'archive' | 'unarchive' | 'delete'

function supports(connection: HarnessConnection, action: Action): boolean {
  const projects = connection.capabilities.projects
  if (!projects || typeof projects !== 'object' || Array.isArray(projects)) return false
  return (projects as Record<string, unknown>)[action] === true
}

async function listHarnessProjects(
  deps: ApiDependencies,
  harnessID: string,
  signal: AbortSignal
): Promise<ClaraHarnessProject[]> {
  const [active, archived] = await Promise.all([
    forwardDtoTo(
      deps,
      harnessID,
      { method: 'GET', path: '/projects', search: query({ archived: false }) },
      signal,
      parseHarnessProjects
    ).catch(() => []),
    forwardDtoTo(
      deps,
      harnessID,
      { method: 'GET', path: '/projects', search: query({ archived: true }) },
      signal,
      parseHarnessProjects
    ).catch(() => []),
  ])
  const byID = new Map<string, ClaraHarnessProject>()
  for (const project of [...active, ...archived]) byID.set(project.id, project)
  return [...byID.values()]
}

export async function resolveHarnessLocation(
  deps: ApiDependencies,
  location: Pick<ProjectLocationState, 'harnessID' | 'directory'>,
  signal: AbortSignal
): Promise<ClaraLocation> {
  return forwardDtoTo(
    deps,
    location.harnessID,
    {
      method: 'GET',
      path: '/locations',
      search: locationQuery(location.directory),
    },
    signal,
    parseClaraLocation
  )
}

/**
 * Resolve one location through its harness. The harness is the authority for the
 * canonical path and for every harness project record that belongs to it; Clara
 * only stores the resulting links.
 */
export async function syncLocation(
  deps: ApiDependencies,
  location: ProjectLocationState,
  signal: AbortSignal,
  resolved?: ClaraLocation
): Promise<{ linked: number; code?: string; message?: string }> {
  const connection = deps.harness.connection(location.harnessID)
  if (!connection) {
    return { linked: 0, code: 'harness_missing', message: 'This harness is no longer paired' }
  }
  if (!connection.online) {
    return { linked: 0, code: 'offline', message: 'The harness adapter is offline' }
  }

  let current: ClaraLocation
  try {
    current = resolved ?? (await resolveHarnessLocation(deps, location, signal))
  } catch (cause) {
    if (cause instanceof ApiRequestError) {
      if (cause.code === LOCATION_NOT_FOUND) {
        deps.harness.spaces.setLocationMissing(location.id, true)
      }
      return { linked: 0, code: cause.code, message: cause.message }
    }
    return { linked: 0, code: 'upstream_error', message: errorMessage(cause) }
  }

  const canonical = current.harnessProject.canonical || current.directory
  const projects = await listHarnessProjects(deps, location.harnessID, signal)
  const matches = new Map<string, ClaraHarnessProject>()
  for (const project of projects) {
    if (project.canonical === canonical || project.id === current.harnessProject.id) {
      matches.set(project.id, project)
    }
  }
  if (matches.size === 0) {
    matches.set(current.harnessProject.id, {
      id: current.harnessProject.id,
      canonical,
      time: { created: Date.now(), updated: Date.now(), active: Date.now() },
      sandboxes: [],
    })
  }

  const snapshotProject = matches.get(current.harnessProject.id) ?? [...matches.values()][0]
  const store = deps.harness.spaces
  const key = repositoryKey(current.repository)
  store.setLocationMissing(location.id, false)
  const result = store.reconcileLocationLinks({
    deviceHarnessIDs: deviceHarnessIDs(deps, location.harnessID),
    ...(key ? { repositoryKey: key } : {}),
    locationID: location.id,
    harnessID: location.harnessID,
    harnessProjectIDs: [...matches.keys()],
    canonical,
    ...(snapshotProject ? { snapshot: harnessSnapshot(snapshotProject) } : {}),
  })
  if (result.conflicts.length > 0) {
    return {
      linked: 0,
      code: 'project_conflict',
      message: 'That directory is already linked to another Clara project',
    }
  }
  return { linked: result.linked }
}

/**
 * Point a location at another directory. The harness resolves the new path
 * before anything is written, so a bad path, an offline harness, or a directory
 * another project owns leaves the location as it was.
 */
export async function relocateLocation(
  deps: ApiDependencies,
  spaceID: string,
  location: ProjectLocationState,
  directory: string,
  signal: AbortSignal
): Promise<void> {
  const store = deps.harness.spaces
  const connection = deps.harness.connection(location.harnessID)
  if (!connection?.online) {
    throw new ApiRequestError(
      409,
      'harness_offline',
      'The harness must be online to change this directory'
    )
  }
  const resolved = await resolveHarnessLocation(deps, { ...location, directory }, signal)
  const canonical = resolved.harnessProject.canonical || resolved.directory
  const projects = store.projects(spaceID)
  const taken =
    projects.some(
      ({ project }) => project.id !== location.projectID && project.canonical === canonical
    ) ||
    projects.some(({ locations }) =>
      locations.some(
        (item) =>
          item.id !== location.id &&
          item.harnessID === location.harnessID &&
          item.directory === directory
      )
    )
  if (taken) {
    throw new ApiRequestError(
      409,
      'project_conflict',
      'That directory is already linked in this space'
    )
  }
  const result = await syncLocation(deps, location, signal, resolved)
  if (result.code) {
    throw new ApiRequestError(409, result.code, result.message ?? 'Could not link that directory')
  }
  store.updateLocation(location.id, { directory })
}

type LocationScope = {
  spaceID?: string
  projectID?: string
}

type RefreshState = {
  probedAt: number
  syncedAt: number
}

/** How long a location can go before Clara asks its harness for the current record. */
const LOCATION_REFRESH_MS = 60_000
const refreshStates = new WeakMap<ApiDependencies, Map<string, RefreshState>>()

function refreshState(deps: ApiDependencies, locationID: string): RefreshState {
  let states = refreshStates.get(deps)
  if (!states) {
    states = new Map()
    refreshStates.set(deps, states)
  }
  let state = states.get(locationID)
  if (!state) {
    state = { probedAt: 0, syncedAt: 0 }
    states.set(locationID, state)
  }
  return state
}

function scopeLocations(deps: ApiDependencies, scope: LocationScope): ProjectLocationState[] {
  const store = deps.harness.spaces
  if (scope.projectID) return store.locations(scope.projectID)
  if (!scope.spaceID) return []
  return store.get(scope.spaceID)?.projects.flatMap((project) => project.locations) ?? []
}

/**
 * A harness can re-key a project when its VCS identity changes, moving every
 * session to the new record. Probe the resolved location first; only rewrite the
 * links when the harness reports a record the location does not link yet. A full
 * sync also folds in sibling records that share the canonical path.
 */
async function refreshLocation(
  deps: ApiDependencies,
  location: ProjectLocationState,
  signal: AbortSignal,
  mode: 'probe' | 'full'
): Promise<void> {
  const state = refreshState(deps, location.id)
  const now = Date.now()
  if (
    mode === 'full'
      ? now - state.syncedAt < LOCATION_REFRESH_MS
      : now - state.probedAt < LOCATION_REFRESH_MS
  ) {
    return
  }
  const connection = deps.harness.connection(location.harnessID)
  if (!connection?.online) return

  let resolved: ClaraLocation
  try {
    resolved = await resolveHarnessLocation(deps, location, signal)
  } catch (cause) {
    if (cause instanceof ApiRequestError && cause.code === LOCATION_NOT_FOUND) {
      deps.harness.spaces.setLocationMissing(location.id, true)
    }
    return
  }
  state.probedAt = Date.now()
  if (location.missingSince !== undefined) {
    deps.harness.spaces.setLocationMissing(location.id, false)
  }

  const key = repositoryKey(resolved.repository)
  if (mode === 'probe' && (!key || key === location.repositoryKey)) {
    const linked = deps.harness.spaces.linksForLocation(location.id)
    if (linked.some((link) => link.harness_project_id === resolved.harnessProject.id)) return
  }

  const result = await syncLocation(deps, location, signal, resolved)
  if (result.code === undefined) state.syncedAt = Date.now()
}

/**
 * Reconcile the locations in a scope before reading from them. This is the read
 * path backstop for harness project ids that changed after the location was
 * linked; it never throws and skips a harness that is offline.
 */
export async function refreshScopeLocations(
  deps: ApiDependencies,
  scope: LocationScope,
  signal: AbortSignal,
  mode: 'probe' | 'full' = 'probe'
): Promise<void> {
  const locations = scopeLocations(deps, scope)
  await Promise.all(
    locations.map((location) =>
      refreshLocation(deps, location, signal, mode).catch(() => undefined)
    )
  )
}

export async function syncSpace(
  deps: ApiDependencies,
  spaceID: string,
  signal: AbortSignal
): Promise<void> {
  const record = deps.harness.spaces.get(spaceID)
  if (!record) throw new ApiRequestError(404, 'not_found', 'That space no longer exists')
  await Promise.all(
    record.projects.flatMap((project) =>
      project.locations.map((location) => syncLocation(deps, location, signal))
    )
  )
}

function spaceLinkGroups(deps: ApiDependencies, spaceID: string): Map<string, string[]> {
  const groups = new Map<string, string[]>()
  for (const link of deps.harness.spaces.linksForSpace(spaceID)) {
    const shared = deps.harness.spaces
      .linksForHarnessProject(link.harness_id, link.harness_project_id)
      .some((other) => other.space_id !== spaceID)
    // A harness project linked from another space is shared work. Archiving or
    // deleting it from this space would change the other space too.
    if (shared) continue
    const current = groups.get(link.harness_id) ?? []
    if (!current.includes(link.harness_project_id)) current.push(link.harness_project_id)
    groups.set(link.harness_id, current)
  }
  return groups
}

async function signalHarness(
  deps: ApiDependencies,
  connection: HarnessConnection,
  projectIDs: string[],
  action: Action,
  signal: AbortSignal
): Promise<ClaraSpaceHarnessResult> {
  const capability = action === 'unarchive' ? 'archive' : action
  if (!supports(connection, capability)) {
    return {
      harnessID: connection.harnessId,
      label: connection.label,
      kind: connection.kind,
      ok: false,
      code: 'unsupported',
      message: `${connection.label} does not support harness project ${action}`,
    }
  }
  if (!connection.online) {
    return {
      harnessID: connection.harnessId,
      label: connection.label,
      kind: connection.kind,
      ok: false,
      code: 'offline',
      message: `${connection.label} is offline`,
    }
  }

  let affected = 0
  try {
    for (const projectID of projectIDs) {
      const result = await forwardResultTo<{ affected?: unknown } | undefined>(
        deps,
        connection.harnessId,
        {
          method: action === 'delete' ? 'DELETE' : 'POST',
          path:
            action === 'delete'
              ? `/projects/${encodeURIComponent(projectID)}`
              : `/projects/${encodeURIComponent(projectID)}/${action}`,
        },
        signal
      )
      if (typeof result?.affected === 'number') affected += result.affected
    }
    return {
      harnessID: connection.harnessId,
      label: connection.label,
      kind: connection.kind,
      ok: true,
      affected,
    }
  } catch (cause) {
    if (cause instanceof ApiRequestError) {
      return {
        harnessID: connection.harnessId,
        label: connection.label,
        kind: connection.kind,
        ok: false,
        code: cause.code,
        message: cause.message,
      }
    }
    return {
      harnessID: connection.harnessId,
      label: connection.label,
      kind: connection.kind,
      ok: false,
      code: 'upstream_error',
      message: errorMessage(cause),
    }
  }
}

/**
 * Ask every linked harness to archive or unarchive its project data. Clara's
 * own state is applied by the route so a missing harness never blocks the user.
 */
export async function signalSpaceArchive(
  deps: ApiDependencies,
  spaceID: string,
  archived: boolean,
  signal: AbortSignal
): Promise<ClaraSpaceHarnessResult[]> {
  const groups = spaceLinkGroups(deps, spaceID)
  const results: ClaraSpaceHarnessResult[] = []
  for (const [harnessID, projectIDs] of groups) {
    const connection = deps.harness.connection(harnessID)
    if (!connection) {
      results.push({
        harnessID,
        label: harnessID,
        kind: '',
        ok: false,
        code: 'harness_missing',
        message: 'This harness is no longer paired',
      })
      continue
    }
    results.push(
      await signalHarness(deps, connection, projectIDs, archived ? 'archive' : 'unarchive', signal)
    )
  }
  return results
}

export async function signalSpaceDelete(
  deps: ApiDependencies,
  spaceID: string,
  signal: AbortSignal
): Promise<ClaraSpaceHarnessResult[]> {
  const groups = spaceLinkGroups(deps, spaceID)
  const results: ClaraSpaceHarnessResult[] = []
  for (const [harnessID, projectIDs] of groups) {
    const connection = deps.harness.connection(harnessID)
    if (!connection) {
      results.push({
        harnessID,
        label: harnessID,
        kind: '',
        ok: false,
        code: 'harness_missing',
        message: 'This harness is no longer paired',
      })
      continue
    }
    results.push(await signalHarness(deps, connection, projectIDs, 'delete', signal))
  }
  return results
}

/**
 * Ask each harness to delete what belongs only to this project. A catch-all
 * record also holds other directories' threads, so those go one at a time and
 * the record itself is never deleted.
 */
export async function signalProjectDelete(
  deps: ApiDependencies,
  projectID: string,
  threads: readonly ProjectThread[],
  signal: AbortSignal
): Promise<ClaraSpaceHarnessResult[]> {
  const store = deps.harness.spaces
  const records = new Map<string, Set<string>>()
  for (const { harnessID } of store.locations(projectID)) records.set(harnessID, new Set())
  for (const link of store.linksForProject(projectID)) {
    if (link.harness_project_id === GLOBAL_HARNESS_PROJECT) continue
    const shared = store
      .linksForHarnessProject(link.harness_id, link.harness_project_id)
      .some((other) => other.project_id !== projectID)
    if (shared) continue
    const current = records.get(link.harness_id) ?? new Set<string>()
    current.add(link.harness_project_id)
    records.set(link.harness_id, current)
  }

  const results: ClaraSpaceHarnessResult[] = []
  for (const [harnessID, recordIDs] of records) {
    const threadIDs = threads.flatMap((thread) =>
      thread.harnessID === harnessID &&
      thread.threadID &&
      thread.harnessProjectID === GLOBAL_HARNESS_PROJECT
        ? [thread.threadID]
        : []
    )
    if (recordIDs.size === 0 && threadIDs.length === 0) continue
    const connection = deps.harness.connection(harnessID)
    if (!connection) {
      results.push({
        harnessID,
        label: harnessID,
        kind: '',
        ok: false,
        code: 'harness_missing',
        message: 'This harness is no longer paired',
      })
      continue
    }
    const result = await signalHarness(deps, connection, [...recordIDs], 'delete', signal)
    results.push(
      result.ok ? await deleteHarnessThreads(deps, connection, result, threadIDs, signal) : result
    )
  }
  return results
}

async function deleteHarnessThreads(
  deps: ApiDependencies,
  connection: HarnessConnection,
  result: ClaraSpaceHarnessResult,
  threadIDs: readonly string[],
  signal: AbortSignal
): Promise<ClaraSpaceHarnessResult> {
  let affected = result.affected ?? 0
  for (const threadID of threadIDs) {
    try {
      await forwardResultTo<unknown>(
        deps,
        connection.harnessId,
        { method: 'DELETE', path: `/threads/${encodeURIComponent(threadID)}` },
        signal
      )
      affected += 1
    } catch (cause) {
      // A thread the harness no longer has is already deleted.
      if (cause instanceof ApiRequestError && cause.status === 404) continue
      return {
        ...result,
        ok: false,
        affected,
        code: cause instanceof ApiRequestError ? cause.code : 'upstream_error',
        message: errorMessage(cause),
      }
    }
  }
  return { ...result, affected }
}

/** Harness projects that are not attached to any Clara project yet. */
export async function availableProjects(
  deps: ApiDependencies,
  spaceID: string,
  harnessID: string,
  signal: AbortSignal
) {
  const connection = deps.harness.connection(harnessID)
  if (!connection) {
    throw new ApiRequestError(404, 'not_found', 'That harness is no longer paired')
  }
  if (!connection.online) {
    throw new ApiRequestError(503, 'harness_offline', 'That harness adapter is offline')
  }
  const projects = await listHarnessProjects(deps, harnessID, signal)
  const store = deps.harness.spaces
  return projects
    .filter((project) => {
      if (store.linkForHarnessProject(harnessID, project.id, spaceID)) return false
      return !store.findLocationByCanonical(harnessID, project.canonical, spaceID)
    })
    .map((project) => ({ connection, project, spaceID }))
}

function harnessSnapshot(project: ClaraHarnessProject) {
  return {
    id: project.id,
    canonical: project.canonical,
    ...(project.vcs ? { vcs: project.vcs } : {}),
    ...(project.icon ? { icon: project.icon } : {}),
    ...(project.sandboxes ? { sandboxes: project.sandboxes } : {}),
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
