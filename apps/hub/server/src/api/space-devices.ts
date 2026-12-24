import type { ClaraLocation, ClaraRepository } from '@clara/api-contract'
import { repositoryKey } from '../spaces/repository-key.ts'
import type { ProjectLocationState } from '../spaces/store.ts'
import { ApiRequestError, type ApiDependencies } from './context.ts'
import { deviceHarnessIDs, hostIDs, requireHost } from './hosts.ts'
import { LOCATION_NOT_FOUND, resolveHarnessLocation, syncLocation } from './space-service.ts'

type Probe = {
  harnessID: string
  resolved?: ClaraLocation
  /** The harness answered that the folder does not exist. */
  missing?: boolean
}

async function probe(
  deps: ApiDependencies,
  harnessID: string,
  directory: string,
  signal: AbortSignal
): Promise<Probe> {
  if (!deps.harness.connection(harnessID)?.online) return { harnessID }
  try {
    const resolved = await resolveHarnessLocation(deps, { harnessID, directory }, signal)
    return { harnessID, resolved }
  } catch (cause) {
    const missing = cause instanceof ApiRequestError && cause.code === LOCATION_NOT_FOUND
    return { harnessID, ...(missing ? { missing } : {}) }
  }
}

function canonicalOf(resolved: ClaraLocation): string {
  return resolved.harnessProject.canonical || resolved.directory
}

function probedRepository(probes: readonly Probe[]): ClaraRepository | undefined {
  return probes.map((item) => item.resolved?.repository).find(Boolean)
}

export type AddFolderInput = {
  /** The adapters to bind; every one on the device when a device was chosen. */
  harnessIDs: readonly string[]
  directory: string
  label?: string
  /** Join this project, whatever Clara would match. */
  projectID?: string
  /** Create a project even when the same repository already has one. */
  separate?: boolean
}

/**
 * Add one folder on one device. A folder the device already has joins its
 * project; another copy of a known repository is refused with
 * `repository_match` so the person decides, and nothing is saved until then.
 */
export async function addFolder(
  deps: ApiDependencies,
  spaceID: string,
  input: AddFolderInput,
  signal: AbortSignal
): Promise<void> {
  const store = deps.harness.spaces
  const directory = input.directory.trim()
  const probes = await Promise.all(
    input.harnessIDs.map((harnessID) => probe(deps, harnessID, directory, signal))
  )
  const resolved = probes.flatMap((item) => (item.resolved ? [item.resolved] : []))
  if (resolved.length === 0 && probes.some((item) => item.missing)) {
    throw new ApiRequestError(
      404,
      'directory_not_found',
      'That folder does not exist on the device'
    )
  }

  const device = deviceHarnessIDs(deps, input.harnessIDs[0] ?? '')
  const key = repositoryKey(probedRepository(probes))
  // A canonical path above the folder names the repository root, not the folder.
  const paths = [
    directory,
    ...resolved.map(canonicalOf).filter((path) => !directory.startsWith(`${path}/`)),
  ]
  const atPath = paths
    .map((path) =>
      store.projectAtPath(spaceID, device, path, { ...(key ? { repositoryKey: key } : {}) })
    )
    .find(Boolean)
  if (atPath && (input.separate || (input.projectID && input.projectID !== atPath.id))) {
    throw new ApiRequestError(
      409,
      'project_conflict',
      'That folder already belongs to another project in this space',
      { projectID: atPath.id }
    )
  }
  const match =
    key && !atPath && !input.projectID && !input.separate
      ? store.projectsForRepository(spaceID, key)[0]
      : undefined
  if (match) {
    throw new ApiRequestError(
      409,
      'repository_match',
      'This folder is a copy of a repository that is already in this space. Add it to that project or keep it separate.',
      { projectID: match.project.id }
    )
  }

  let projectID = input.projectID ?? atPath?.id
  const known = new Set(projectID ? store.locations(projectID).map((location) => location.id) : [])
  const bound: Array<{ location: ProjectLocationState; probe: Probe }> = []
  for (const item of probes) {
    if (item.missing) continue
    const location = store.addProject(spaceID, {
      harnessID: item.harnessID,
      directory,
      deviceHarnessIDs: device,
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(projectID ? { projectID } : {}),
      ...(input.separate ? { separate: true } : {}),
      ...(key ? { repositoryKey: key } : {}),
    })
    projectID = location.projectID
    bound.push({ location, probe: item })
  }
  store.addSpaceDevice(spaceID, device)

  let conflicts = 0
  for (const { location, probe: item } of bound) {
    const result = await syncLocation(deps, location, signal, item.resolved)
    if (result.code !== 'project_conflict') continue
    conflicts += 1
    if (!known.has(location.id)) store.removeLocation(spaceID, location.projectID, location.id)
  }
  if (conflicts > 0 && conflicts === bound.length) {
    throw new ApiRequestError(
      409,
      'project_conflict',
      'That directory is already linked to another Clara project'
    )
  }
}

/** How long to wait before asking a harness again about a folder it lacks. */
const FILL_RETRY_MS = 10 * 60_000
const fillAttempts = new WeakMap<ApiDependencies, Map<string, number>>()

/**
 * Bind harnesses that joined a device after its projects were added. Only a
 * folder the harness can open is added, so an unrelated harness leaves no
 * unresolved locations behind.
 */
export async function fillDeviceLocations(
  deps: ApiDependencies,
  spaceID: string,
  signal: AbortSignal,
  options: { retry?: boolean } = {}
): Promise<void> {
  const store = deps.harness.spaces
  const hosts = hostIDs(deps)
  const attempts = fillAttempts.get(deps) ?? new Map<string, number>()
  fillAttempts.set(deps, attempts)

  for (const { project, locations } of store.projects(spaceID)) {
    const folders = new Map<string, { directory: string; harnessIDs: Set<string>; host: string }>()
    for (const location of locations) {
      const host = hosts.get(location.harnessID)
      if (!host || location.missingSince !== undefined) continue
      const id = `${host}\u0000${location.directory}`
      const folder = folders.get(id) ?? {
        directory: location.directory,
        harnessIDs: new Set<string>(),
        host,
      }
      folder.harnessIDs.add(location.harnessID)
      folders.set(id, folder)
    }
    for (const { directory, harnessIDs, host } of folders.values()) {
      for (const [harnessID, candidate] of hosts) {
        if (candidate !== host || harnessIDs.has(harnessID)) continue
        if (!deps.harness.connection(harnessID)?.online) continue
        const attempt = `${harnessID}\u0000${project.id}\u0000${directory}`
        const last = attempts.get(attempt)
        if (!options.retry && last !== undefined && Date.now() - last < FILL_RETRY_MS) continue
        attempts.set(attempt, Date.now())
        const { resolved } = await probe(deps, harnessID, directory, signal)
        if (!resolved || !store.projectState(project.id)) continue
        if (store.findLocationByCanonical(harnessID, directory, spaceID)) continue
        const location = store.addProject(spaceID, {
          harnessID,
          directory,
          projectID: project.id,
        })
        const result = await syncLocation(deps, location, signal, resolved)
        if (result.code) store.removeLocation(spaceID, location.projectID, location.id)
      }
    }
  }
}

export type RelinkInput = {
  hostID: string
  /** The folder the project uses on this device today. */
  from: string
  directory: string
  /** Accept a folder that holds a different repository. */
  force?: boolean
}

/**
 * Point a project at a folder that moved on one device. Every online harness
 * must resolve the new folder before anything is written, so a failure leaves
 * the project as it was. The project keeps its ID, threads, and settings.
 */
export async function relinkProject(
  deps: ApiDependencies,
  spaceID: string,
  projectID: string,
  input: RelinkInput,
  signal: AbortSignal
): Promise<void> {
  const store = deps.harness.spaces
  const device = requireHost(deps, input.hostID)
  const directory = input.directory.trim()
  const locations = store
    .locations(projectID)
    .filter((item) => device.includes(item.harnessID) && item.directory === input.from)
  if (locations.length === 0) {
    throw new ApiRequestError(404, 'not_found', 'That project no longer uses this folder')
  }
  const probes = await Promise.all(
    locations.map((item) => probe(deps, item.harnessID, directory, signal))
  )
  if (!locations.some((item) => deps.harness.connection(item.harnessID)?.online)) {
    throw new ApiRequestError(
      409,
      'harness_offline',
      'The device must be online to relink a folder'
    )
  }
  for (const item of probes) {
    if (item.resolved || !deps.harness.connection(item.harnessID)?.online) continue
    throw new ApiRequestError(
      item.missing ? 404 : 502,
      item.missing ? 'directory_not_found' : 'upstream_error',
      item.missing
        ? 'That folder does not exist on the device'
        : 'A harness on this device could not open that folder'
    )
  }

  const key = repositoryKey(probedRepository(probes))
  const previousKey = locations.map((item) => item.repositoryKey).find(Boolean)
  if (previousKey && key !== previousKey && !input.force) {
    throw new ApiRequestError(
      409,
      'repository_mismatch',
      'That folder is not the same repository as this project'
    )
  }
  const canonicals = probes.flatMap((item) => (item.resolved ? [canonicalOf(item.resolved)] : []))
  const taken = [directory, ...canonicals].some((path) =>
    store.projectAtPath(spaceID, device, path, {
      exceptProjectID: projectID,
      ...(key ? { repositoryKey: key } : {}),
    })
  )
  if (taken) {
    throw new ApiRequestError(
      409,
      'project_conflict',
      'That folder already belongs to another project in this space'
    )
  }

  const project = store.projectState(projectID)
  const wasCanonical = locations.some(
    (item) => project?.canonical === item.canonical || project?.canonical === item.directory
  )
  for (const [index, location] of locations.entries()) {
    const resolved = probes[index]?.resolved
    store.retainLocationLinks(location.id)
    store.updateLocation(location.id, {
      directory,
      canonical: resolved ? canonicalOf(resolved) : null,
      repositoryKey: key ?? null,
    })
    const moved = store.location(location.id)
    if (moved && resolved) await syncLocation(deps, moved, signal, resolved)
  }
  if (wasCanonical && store.projectState(projectID)) {
    store.setProjectCanonical(projectID, canonicals[0] ?? directory)
  }
}
