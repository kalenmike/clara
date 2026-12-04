import { ACTIVE_PROJECT_LIMIT } from '@/lib/storage'

export function sameProjectIDs(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

/** Append a project, dropping the oldest one once the selection is full. */
export function addActiveProject(projectIDs: readonly string[], projectID: string): string[] {
  if (projectIDs.includes(projectID)) return [...projectIDs]
  const next = [...projectIDs, projectID]
  return next.length > ACTIVE_PROJECT_LIMIT ? next.slice(next.length - ACTIVE_PROJECT_LIMIT) : next
}

export function removeActiveProject(projectIDs: readonly string[], projectID: string): string[] {
  if (!projectIDs.includes(projectID)) return [...projectIDs]
  return projectIDs.filter((id) => id !== projectID)
}

/**
 * Toggle a choice in the project selector. The project currently open in the
 * view always stays selected, and the list never grows past the limit.
 */
export function toggleActiveProject(
  projectIDs: readonly string[],
  projectID: string,
  activeProjectID: string | null
): string[] {
  if (projectID === activeProjectID) return [...projectIDs]
  if (projectIDs.includes(projectID)) return removeActiveProject(projectIDs, projectID)
  if (projectIDs.length >= ACTIVE_PROJECT_LIMIT) return [...projectIDs]
  return [...projectIDs, projectID]
}

/**
 * Drop projects that no longer exist and keep the open project in the list.
 * The active project is added last so a full list loses its oldest choice.
 */
export function pruneActiveProjects(
  projectIDs: readonly string[],
  availableProjectIDs: ReadonlySet<string>,
  activeProjectID: string | null
): string[] {
  const kept = projectIDs.filter((id) => availableProjectIDs.has(id))
  if (
    !activeProjectID ||
    !availableProjectIDs.has(activeProjectID) ||
    kept.includes(activeProjectID)
  ) {
    return kept
  }
  return addActiveProject(kept, activeProjectID)
}
