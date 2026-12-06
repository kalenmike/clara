import type { ClaraHarnessProject, ClaraSpaceHarnessResult } from '@clara/api-contract'
import type { HarnessConnection } from '../harness/types.ts'
import type { ProjectLocationState } from '../spaces/store.ts'
import { ApiRequestError, type ApiDependencies } from './context.ts'
import { forwardDtoTo, parseClaraLocation, parseHarnessProjects } from './dto.ts'
import { forwardResultTo, locationQuery, query } from './harness.ts'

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

/**
 * Resolve one location through its harness. The harness is the authority for the
 * canonical path and for every harness project record that belongs to it; Clara
 * only stores the resulting links.
 */
export async function syncLocation(
  deps: ApiDependencies,
  location: ProjectLocationState,
  signal: AbortSignal
): Promise<{ linked: number; code?: string; message?: string }> {
  const connection = deps.harness.connection(location.harnessID)
  if (!connection) {
    return { linked: 0, code: 'harness_missing', message: 'This harness is no longer paired' }
  }
  if (!connection.online) {
    return { linked: 0, code: 'offline', message: 'The harness adapter is offline' }
  }

  let resolved
  try {
    resolved = await forwardDtoTo(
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
  } catch (cause) {
    if (cause instanceof ApiRequestError) {
      return { linked: 0, code: cause.code, message: cause.message }
    }
    return { linked: 0, code: 'upstream_error', message: errorMessage(cause) }
  }

  const canonical = resolved.harnessProject.canonical || resolved.directory
  const projects = await listHarnessProjects(deps, location.harnessID, signal)
  const matches = new Map<string, ClaraHarnessProject>()
  for (const project of projects) {
    if (project.canonical === canonical || project.id === resolved.harnessProject.id) {
      matches.set(project.id, project)
    }
  }
  if (matches.size === 0) {
    matches.set(resolved.harnessProject.id, {
      id: resolved.harnessProject.id,
      canonical,
      time: { created: Date.now(), updated: Date.now(), active: Date.now() },
      sandboxes: [],
    })
  }

  const snapshotProject = matches.get(resolved.harnessProject.id) ?? [...matches.values()][0]
  const store = deps.harness.spaces
  const result = store.reconcileLocationLinks({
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
