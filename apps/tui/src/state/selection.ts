import type { ClaraProject, ClaraProjectLocation, ClaraSession, ClaraSpace } from '@clara/sdk'
import { isSubagentSession } from '@clara/sdk'
import { isArchivedSession } from './threads.ts'

/** The header always shows five slots. */
export const SPACE_SLOT_LIMIT = 5

/** Drop empty and repeated IDs, preserving order and stopping at the limit. */
export function normalizeSpaceIDs(value: unknown, limit = SPACE_SLOT_LIMIT): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const next: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue
    seen.add(item)
    next.push(item)
    if (next.length === limit) break
  }
  return next
}

/** Append a space, dropping the oldest one once the selection is full. */
export function addSpaceID(spaceIDs: readonly string[], spaceID: string): string[] {
  if (!spaceID) return [...spaceIDs]
  if (spaceIDs.includes(spaceID)) return [...spaceIDs]
  const next = [...spaceIDs, spaceID]
  return next.length > SPACE_SLOT_LIMIT ? next.slice(next.length - SPACE_SLOT_LIMIT) : next
}

export function removeSpaceID(spaceIDs: readonly string[], spaceID: string): string[] {
  if (!spaceIDs.includes(spaceID)) return [...spaceIDs]
  return spaceIDs.filter((id) => id !== spaceID)
}

/**
 * Drop spaces that no longer exist and keep the open space in the list. The
 * active space is added last so a full list loses its oldest choice.
 */
export function pruneSpaceIDs(
  spaceIDs: readonly string[],
  availableIDs: ReadonlySet<string>,
  activeSpaceID: string | null | undefined
): string[] {
  const kept = spaceIDs.filter((id) => availableIDs.has(id))
  if (!activeSpaceID || !availableIDs.has(activeSpaceID) || kept.includes(activeSpaceID)) {
    return kept
  }
  return addSpaceID(kept, activeSpaceID)
}

/**
 * Pick the project a space's next action should use: the remembered project,
 * then the space default, then the first project that can start work, then the
 * first project at all.
 */
export function resolveProject(
  space: ClaraSpace | null | undefined,
  projectID?: string | null
): ClaraProject | undefined {
  if (!space) return undefined
  const projects = space.projects

  const chosen = projectID ? projects.find((project) => project.id === projectID) : undefined
  if (chosen) return chosen

  const fallback = space.defaultProjectID
    ? projects.find((project) => project.id === space.defaultProjectID)
    : undefined
  if (fallback) return fallback

  const startableProject = projects.find((project) =>
    project.locations.some((location) => location.linked && location.online)
  )
  return startableProject ?? projects[0]
}

/**
 * Pick the location a project should show: the remembered location when it is
 * linked, then the project default, then the first linked location that is
 * online, then the first linked location. An offline location stays visible so
 * a choice never disappears underneath the person.
 */
export function resolveLocation(
  project: ClaraProject | null | undefined,
  locationID?: string | null
): ClaraProjectLocation | undefined {
  if (!project) return undefined
  const linked = project.locations.filter((location) => location.linked)

  const chosen = locationID ? linked.find((location) => location.id === locationID) : undefined
  if (chosen) return chosen

  if (project.defaultLocationID) {
    const fallback = linked.find((location) => location.id === project.defaultLocationID)
    if (fallback) return fallback
  }

  return linked.find((location) => location.online) ?? linked[0]
}

/**
 * Pick the thread a space's view should show. A requested thread wins while it
 * is still an active primary session; otherwise the most recently updated one
 * does. Archived sessions and delegated child runs are never opened here.
 */
export function resolveThreadID(
  sessions: readonly ClaraSession[],
  requestedID?: string | null
): string | undefined {
  const eligible = sessions.filter(
    (session) => !isArchivedSession(session) && !isSubagentSession(session)
  )

  if (requestedID) {
    const requested = eligible.find((session) => session.id === requestedID)
    if (requested) return requested.id
  }

  let newest: ClaraSession | undefined
  for (const session of eligible) {
    if (!newest || session.time.updated > newest.time.updated) newest = session
  }
  return newest?.id
}

/** A session can only start where the harness has linked and is reachable. */
export function startable(location: ClaraProjectLocation | null | undefined): boolean {
  return Boolean(location?.linked && location.online)
}
