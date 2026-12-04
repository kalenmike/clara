import type {
  ClaraProject,
  ClaraProjectLocation,
  ClaraSession,
  ClaraSpace,
} from '@clara/api-contract'
import { harnessHostSummary } from '@clara/shared-types'
import { pathBasename, samePath } from '@/lib/path'

/** Every location under a space's projects, in project order. */
export function spaceLocations(space: ClaraSpace | null | undefined): ClaraProjectLocation[] {
  if (!space) return []
  return space.projects.flatMap((project) => project.locations)
}

/** Locations on a project that can hold sessions, across every harness. */
export function projectLocations(project: ClaraProject | null | undefined): ClaraProjectLocation[] {
  if (!project) return []
  return project.locations.filter((location) => location.linked)
}

/** A session can only start where the harness has linked and is reachable. */
export function isLocationStartable(location: ClaraProjectLocation): boolean {
  return location.linked && location.online
}

/**
 * The project location a session came from. The Clara project and harness win,
 * then the directory, and finally the harness alone so older payloads still
 * resolve a label.
 */
export function sessionLocation(
  session: ClaraSession,
  locations: readonly ClaraProjectLocation[]
): ClaraProjectLocation | undefined {
  const candidates = session.projectID
    ? locations.filter((location) => location.projectID === session.projectID)
    : locations
  const sameHarness = candidates.filter(
    (location) => !session.harnessID || location.harnessID === session.harnessID
  )
  const directory = session.location.directory
  const sameDirectory = sameHarness.find((location) =>
    samePath(location.canonical ?? location.directory, directory)
  )
  if (sameDirectory) return sameDirectory
  return sameHarness[0]
}

/**
 * The directory name a sidebar row can show for a session. The location label
 * wins over the folder name, matching the New thread menu.
 */
export function sessionDirectoryLabel(
  session: ClaraSession,
  locations: readonly ClaraProjectLocation[]
): string | undefined {
  const directory = session.location.directory.trim()
  if (!directory) return undefined
  const candidates = session.projectID
    ? locations.filter((location) => location.projectID === session.projectID)
    : locations
  const match = candidates.find(
    (location) =>
      (!session.harnessID || location.harnessID === session.harnessID) &&
      samePath(location.canonical ?? location.directory, directory)
  )
  const label = match?.label?.trim()
  return label || pathBasename(directory) || directory
}

/** The newest session that ran under one project location. */
export function latestSessionInLocation(
  sessions: readonly ClaraSession[],
  location: ClaraProjectLocation | null | undefined
): ClaraSession | undefined {
  if (!location) return undefined
  let latest: ClaraSession | undefined
  for (const session of sessions) {
    if (sessionLocation(session, [location]) === undefined) continue
    if (!latest || session.time.updated > latest.time.updated) latest = session
  }
  return latest
}

/** The newest session that ran in any of the locations sharing a directory. */
export function latestSessionInDirectory(
  sessions: readonly ClaraSession[],
  locations: readonly ClaraProjectLocation[]
): ClaraSession | undefined {
  if (locations.length === 0) return undefined
  let latest: ClaraSession | undefined
  for (const session of sessions) {
    if (!sessionLocation(session, locations)) continue
    if (!latest || session.time.updated > latest.time.updated) latest = session
  }
  return latest
}

/**
 * The newest session on one harness. Models belong to the adapter, so this can
 * carry the last model across directories on the same machine and harness.
 */
export function latestSessionForHarness(
  sessions: readonly ClaraSession[],
  harnessID: string | null | undefined
): ClaraSession | undefined {
  if (!harnessID) return undefined
  let latest: ClaraSession | undefined
  for (const session of sessions) {
    if (session.harnessID !== harnessID) continue
    if (!latest || session.time.updated > latest.time.updated) latest = session
  }
  return latest
}

export type LocationDirectory = {
  /** One row per directory, even when several harnesses can open it. */
  key: string
  directory: string
  /** The location this directory used last, when one was used before. */
  lastUsed: ClaraProjectLocation | undefined
  /** The row's display location: the last-used one, else the first. */
  preferred: ClaraProjectLocation
  locations: ClaraProjectLocation[]
}

/**
 * Collapse locations to one row per directory. The same path can exist on
 * several harnesses; the New thread menu lists the directory once and lets the
 * harness picker choose the adapter.
 */
export function uniqueLocationDirectories(
  locations: readonly ClaraProjectLocation[],
  preferredLocationID?: string | null,
  options: { includeUnlinked?: boolean } = {}
): LocationDirectory[] {
  const groups = new Map<string, LocationDirectory>()
  for (const location of locations) {
    if (!location.linked && !options.includeUnlinked) continue
    const directory = location.canonical ?? location.directory
    const key = directory.trim() || location.id
    const group = groups.get(key)
    if (group) {
      group.locations.push(location)
      continue
    }
    groups.set(key, {
      key,
      directory,
      lastUsed: undefined,
      preferred: location,
      locations: [location],
    })
  }

  return [...groups.values()].map((group) => {
    const lastUsed = group.locations.find((location) => location.id === preferredLocationID)
    return { ...group, lastUsed, preferred: lastUsed ?? group.locations[0] }
  })
}

/** The directory title shown in the New thread menu. */
export function directoryDisplayName(directory: LocationDirectory): string {
  const label = directory.locations
    .map((location) => location.label?.trim())
    .find((value): value is string => Boolean(value))
  if (label) return label
  return pathBasename(directory.directory) || directory.directory
}

/** The VCS chip a directory row shows, e.g. GIT, when a location reports one. */
export function directoryVcsLabel(directory: LocationDirectory): string | undefined {
  const vcs = [directory.preferred.vcs, ...directory.locations.map((location) => location.vcs)]
    .map((value) => value?.trim())
    .find(Boolean)
  return vcs ? vcs.toUpperCase() : undefined
}

/** The machines a directory row can start on, one label per host. */
export function directoryMachineLabels(directory: LocationDirectory): string[] {
  const hosts = directory.locations
    .map((location) => harnessHostSummary(location.harnessHost))
    .filter((label): label is string => Boolean(label))
  if (hosts.length > 0) return [...new Set(hosts)]
  const labels = directory.locations.map((location) => location.harnessLabel.trim()).filter(Boolean)
  return [...new Set(labels)]
}

/** A location that can open a directory right now. */
export function directoryStartableLocations(
  space: ClaraSpace | null | undefined,
  directory: string | null | undefined
): ClaraProjectLocation[] {
  if (!space || !directory) return []
  return spaceLocations(space).filter(
    (location) =>
      isLocationStartable(location) && (location.canonical ?? location.directory) === directory
  )
}

/**
 * The location a new thread should use when a directory has more than one
 * harness. The newest session in that directory wins, then the location last
 * started for the space when it belongs to the directory.
 */
export function preferredDirectoryLocation(
  directory: LocationDirectory,
  sessions: readonly ClaraSession[]
): ClaraProjectLocation | undefined {
  const startable = directory.locations.filter(isLocationStartable)
  if (startable.length === 0) return undefined

  const latest = latestSessionInDirectory(sessions, directory.locations)
  if (latest) {
    const match =
      directory.locations.find(
        (location) =>
          latest.harnessID === location.harnessID && latest.projectID === location.projectID
      ) ?? directory.locations.find((location) => location.harnessID === latest.harnessID)
    return match && isLocationStartable(match) ? match : undefined
  }

  return directory.lastUsed && isLocationStartable(directory.lastUsed)
    ? directory.lastUsed
    : undefined
}

export type SpaceLocationTarget = {
  project: ClaraProject | null
  /** The location to show, even when it is offline so the choice stays visible. */
  location: ClaraProjectLocation | null
  /** Whether work can start in the target location right now. */
  startable: boolean
}

/**
 * Pick the project and location a space's next action should use:
 *
 * 1. the project last used for this space, then the space default,
 * 2. the location last used for that project,
 * 3. the first online location, then the first linked location.
 *
 * Passing `harnessID` restricts the search to one harness so moving an existing
 * session can never land in a location on a different harness. Passing
 * `projectIDs` restricts the candidates to the projects a filter keeps.
 */
export function resolveSpaceLocationTarget(
  space: ClaraSpace | null | undefined,
  lastProjectID?: string | null,
  lastLocationID?: string | null,
  options: { harnessID?: string | null; projectIDs?: ReadonlySet<string> | null } = {}
): SpaceLocationTarget {
  if (!space) return { project: null, location: null, startable: false }
  const projects = space.projects.filter(
    (project) =>
      (!options.projectIDs || options.projectIDs.has(project.id)) &&
      project.locations.some(
        (location) => !options.harnessID || location.harnessID === options.harnessID
      )
  )
  const project =
    projects.find((item) => item.id === lastProjectID) ??
    projects.find((item) => item.id === space.defaultProjectID) ??
    projects[0] ??
    null
  if (!project) return { project: null, location: null, startable: false }

  const candidates = options.harnessID
    ? project.locations.filter((location) => location.harnessID === options.harnessID)
    : project.locations
  const linked = candidates.filter((location) => location.linked)
  const location =
    linked.find((item) => item.id === lastLocationID) ??
    linked.find((item) => item.id === project.defaultLocationID) ??
    linked.find((item) => item.online) ??
    linked[0] ??
    null
  return {
    project,
    location,
    startable: location ? isLocationStartable(location) : false,
  }
}

/** Whether a space's projects live on more than one paired harness. */
export function spaceSpansHarnesses(space: ClaraSpace | null | undefined): boolean {
  if (!space) return false
  return new Set(spaceLocations(space).map((location) => location.harnessID)).size > 1
}

function shortHarnessID(harnessID: string): string {
  const trimmed = harnessID.trim()
  return trimmed.length > 6 ? trimmed.slice(-6) : trimmed
}

/**
 * Harness labels keyed by location id. The host the adapter reports is enough
 * to tell two machines apart; a short harness id stays as the fallback when no
 * host is known yet.
 */
export function locationHarnessLabels(
  locations: readonly ClaraProjectLocation[]
): Map<string, string> {
  const describe = (location: ClaraProjectLocation): string => {
    const label = location.harnessLabel.trim() || location.harnessID
    const host = harnessHostSummary(location.harnessHost)
    return host ? `${label} · ${host}` : label
  }

  const harnessesByLabel = new Map<string, Set<string>>()
  for (const location of locations) {
    const label = describe(location)
    const harnesses = harnessesByLabel.get(label) ?? new Set<string>()
    harnesses.add(location.harnessID)
    harnessesByLabel.set(label, harnesses)
  }

  const labels = new Map<string, string>()
  for (const location of locations) {
    const label = describe(location)
    const duplicate = (harnessesByLabel.get(label)?.size ?? 0) > 1
    labels.set(location.id, duplicate ? `${label} (${shortHarnessID(location.harnessID)})` : label)
  }
  return labels
}

/** The name shown for a project, falling back to its first location folder. */
export function projectLabel(project: ClaraProject): string {
  const name = project.name?.trim()
  if (name) return name
  const location = project.locations[0]
  const directory = location?.canonical ?? location?.directory ?? project.canonical
  return pathBasename(directory) || directory || 'Untitled project'
}
