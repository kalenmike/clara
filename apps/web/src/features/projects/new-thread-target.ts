import type {
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpace,
  ClaraThread,
} from '@clara/api-contract'
import { canStartIn, deviceName, locationHostID } from '@/features/projects/project-devices'
import { projectLabel } from '@/features/projects/project-locations'

/** Why a new thread did not open where the person last worked. */
export type StartFallback = {
  kind: 'project' | 'device'
  /** The offline project or device. */
  wanted: string
  /** What opened instead. */
  using: string
  isDefault: boolean
}

export type NewThreadTarget = {
  project: ClaraProject
  location: ClaraProjectLocation
  fallback?: StartFallback
}

export type NewThreadHistory = {
  lastProjectID?: string | null
  /** The location last used in a project. */
  lastLocationID: (projectID: string) => string | null
  /** Threads of the space, used to keep the harness last used in a project. */
  threads?: readonly ClaraThread[]
}

function newestThreadLocation(
  project: ClaraProject,
  candidates: readonly ClaraProjectLocation[],
  threads: readonly ClaraThread[]
): ClaraProjectLocation | undefined {
  let newest: { updated: number; location: ClaraProjectLocation } | undefined
  for (const thread of threads) {
    if (thread.projectID !== project.id) continue
    if (newest && thread.time.updated <= newest.updated) continue
    const location = candidates.find((item) => item.harnessID === thread.harnessID)
    if (location) newest = { updated: thread.time.updated, location }
  }
  return newest?.location
}

function locationInProject(
  space: ClaraSpace,
  project: ClaraProject,
  history: NewThreadHistory
): NewThreadTarget | undefined {
  const startable = project.locations.filter(canStartIn)
  if (startable.length === 0) return undefined
  const lastID = history.lastLocationID(project.id)
  const last = project.locations.find((location) => location.id === lastID)
  if (last && startable.includes(last)) return { project, location: last }

  const sameDevice = last
    ? startable.filter((location) => locationHostID(location) === locationHostID(last))
    : []
  const candidates = sameDevice.length > 0 ? sameDevice : startable
  const location =
    candidates.find((item) => item.id === project.defaultLocationID) ??
    newestThreadLocation(project, candidates, history.threads ?? []) ??
    candidates[0]!
  if (!last || sameDevice.length > 0) return { project, location }
  return {
    project,
    location,
    fallback: {
      kind: 'device',
      wanted: deviceName(space, last),
      using: deviceName(space, location),
      isDefault: false,
    },
  }
}

/**
 * Where New thread starts: the project last used in the space, its default
 * project, then the first one online. The sidebar filter plays no part; it only
 * decides which threads are visible. Leaving the expected project or device
 * always reports a fallback, so the composer can point it out.
 */
export function resolveNewThreadTarget(
  space: ClaraSpace | null | undefined,
  history: NewThreadHistory
): NewThreadTarget | undefined {
  if (!space) return undefined
  const byID = (id: string | null | undefined) =>
    id ? space.projects.find((project) => project.id === id) : undefined
  const last = byID(history.lastProjectID)
  const defaultProject = byID(space.defaultProjectID)
  const wanted = last ?? defaultProject
  const order = new Set([last, defaultProject, ...space.projects])
  for (const project of order) {
    const target = project && locationInProject(space, project, history)
    if (!target) continue
    if (!wanted || target.project === wanted) return target
    return {
      ...target,
      fallback: {
        kind: 'project',
        wanted: projectLabel(wanted),
        using: projectLabel(target.project),
        isDefault: target.project === defaultProject,
      },
    }
  }
  return undefined
}

export function describeStartFallback(fallback: StartFallback): string {
  if (fallback.kind === 'device') {
    return `${fallback.wanted} is offline. Using this project on ${fallback.using}.`
  }
  return `${fallback.wanted} is offline. Using ${fallback.using}${
    fallback.isDefault ? ', this Space’s default' : ''
  }.`
}
