import type {
  ClaraProject,
  ClaraProjectLocation,
  ClaraThread,
  ClaraSpace,
} from '@clara/api-contract'
import { harnessHostSummary } from '@clara/shared-types'
import { pathBasename, samePath } from '@/lib/path'

/** Every location under a space's projects, in project order. */
export function spaceLocations(space: ClaraSpace | null | undefined): ClaraProjectLocation[] {
  if (!space) return []
  return space.projects.flatMap((project) => project.locations)
}

/** Locations on a project that can hold threads, across every harness. */
export function projectLocations(project: ClaraProject | null | undefined): ClaraProjectLocation[] {
  if (!project) return []
  return project.locations.filter((location) => location.linked)
}

/** A thread can only start where the harness has linked and is reachable. */
export function isLocationStartable(location: ClaraProjectLocation): boolean {
  return location.linked && location.online
}

/**
 * The project location a thread came from. The Clara project and harness win,
 * then the directory, and finally the harness alone so older payloads still
 * resolve a label.
 */
export function threadLocation(
  thread: ClaraThread,
  locations: readonly ClaraProjectLocation[]
): ClaraProjectLocation | undefined {
  const candidates = thread.projectID
    ? locations.filter((location) => location.projectID === thread.projectID)
    : locations
  const sameHarness = candidates.filter(
    (location) => !thread.harnessID || location.harnessID === thread.harnessID
  )
  const directory = thread.location.directory
  const sameDirectory = sameHarness.find((location) =>
    samePath(location.canonical ?? location.directory, directory)
  )
  if (sameDirectory) return sameDirectory
  return sameHarness[0]
}

/**
 * Pick a location on the thread's harness to recover a thread whose directory
 * disappeared. Prefer the project's default location, then its canonical main
 * location, and never choose the missing directory or another harness.
 */
export function missingDirectoryRecoveryLocation(
  project: ClaraProject | null | undefined,
  thread: Pick<ClaraThread, 'harnessID'>,
  missingDirectory: string | null | undefined
): ClaraProjectLocation | undefined {
  if (!project) return undefined
  if (!thread.harnessID && new Set(project.locations.map((item) => item.harnessID)).size > 1) {
    return undefined
  }
  const onHarness = thread.harnessID
    ? project.locations.filter((location) => location.harnessID === thread.harnessID)
    : project.locations
  const missing = missingDirectory ?? undefined
  const candidates = onHarness.filter(
    (location) =>
      !samePath(location.directory, missing) &&
      !samePath(location.canonical ?? location.directory, missing)
  )
  if (candidates.length === 0) return undefined

  const preferred = candidates.find((location) => location.id === project.defaultLocationID)
  if (preferred) return preferred

  const canonical = candidates.find(
    (location) =>
      samePath(location.canonical ?? location.directory, project.canonical) ||
      samePath(location.directory, project.canonical)
  )
  if (canonical) return canonical

  return (
    candidates.find((location) => location.linked && location.online) ??
    candidates.find((location) => location.linked) ??
    candidates[0]
  )
}

/**
 * The name a thread row can show for its project. It names the Clara Project,
 * never the harness session directory: a worktree thread runs in a folder named
 * after its branch, so showing that folder would hide which project it belongs
 * to. The Project resolves from the thread record, and an unlinked thread keeps
 * its own folder as the only available name.
 */
export function threadProjectLabel(
  thread: ClaraThread,
  projects: readonly ClaraProject[]
): string | undefined {
  const directory = thread.location.directory.trim()
  if (!directory) return undefined
  const project = thread.projectID
    ? projects.find((item) => item.id === thread.projectID)
    : undefined
  if (project) return projectLabel(project)
  return pathBasename(directory) || directory
}

/** The newest thread that ran in any of the locations sharing a directory. */
function latestThreadInDirectory(
  threads: readonly ClaraThread[],
  locations: readonly ClaraProjectLocation[]
): ClaraThread | undefined {
  if (locations.length === 0) return undefined
  let latest: ClaraThread | undefined
  for (const thread of threads) {
    if (!threadLocation(thread, locations)) continue
    if (!latest || thread.time.updated > latest.time.updated) latest = thread
  }
  return latest
}

/**
 * The newest thread on one harness. Models belong to the adapter, so this can
 * carry the last model across directories on the same machine and harness.
 */
export function latestThreadForHarness(
  threads: readonly ClaraThread[],
  harnessID: string | null | undefined
): ClaraThread | undefined {
  if (!harnessID) return undefined
  let latest: ClaraThread | undefined
  for (const thread of threads) {
    if (thread.harnessID !== harnessID) continue
    if (!latest || thread.time.updated > latest.time.updated) latest = thread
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

/**
 * The directory title shown in the New thread menu. A custom Project name wins
 * when the Project has one directory; with several, each row keeps its own
 * Location label or folder so the rows stay distinct.
 */
export function directoryDisplayName(
  directory: LocationDirectory,
  projects: readonly ClaraProject[] = []
): string {
  const project = projects.find((item) => item.id === directory.preferred.projectID)
  const name = project?.name?.trim()
  if (
    name &&
    uniqueLocationDirectories(project?.locations ?? [], null, { includeUnlinked: true }).length ===
      1
  ) {
    return name
  }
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
 * harness. The newest thread in that directory wins, then the location last
 * started for the space when it belongs to the directory.
 */
export function preferredDirectoryLocation(
  directory: LocationDirectory,
  threads: readonly ClaraThread[]
): ClaraProjectLocation | undefined {
  const startable = directory.locations.filter(isLocationStartable)
  if (startable.length === 0) return undefined

  const latest = latestThreadInDirectory(threads, directory.locations)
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
 * thread can never land in a location on a different harness. Passing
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

/**
 * The name shown for a project: its custom name, then a Location label, then
 * its first location folder.
 */
export function projectLabel(project: ClaraProject): string {
  const name = project.name?.trim()
  if (name) return name
  const label = project.locations
    .map((location) => location.label?.trim())
    .find((value): value is string => Boolean(value))
  if (label) return label
  const location = project.locations[0]
  const directory = location?.canonical ?? location?.directory ?? project.canonical
  return pathBasename(directory) || directory || 'Untitled project'
}
