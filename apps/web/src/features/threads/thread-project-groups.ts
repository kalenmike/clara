import type { ClaraProject, ClaraProjectLocation, ClaraThread } from '@clara/api-contract'
import { projectLabel, threadLocation } from '@/features/projects/project-locations'

export type ThreadProjectGroup = {
  key: string
  project: ClaraProject | null
  label: string
  threads: ClaraThread[]
}

/** The project a thread resolves to, falling back to its recorded location. */
function resolveProjectID(
  thread: ClaraThread,
  locations: readonly ClaraProjectLocation[]
): string | undefined {
  return thread.projectID ?? threadLocation(thread, locations)?.projectID
}

/**
 * Group threads under the projects a space shows, keeping the caller's thread
 * order inside each group. Threads that do not resolve to a supplied project
 * collect in a trailing "Other" group.
 */
export function groupThreadsByProject(
  threads: readonly ClaraThread[],
  projects: readonly ClaraProject[],
  locations: readonly ClaraProjectLocation[],
  options?: { includeEmptyProjects?: boolean }
): ThreadProjectGroup[] {
  const buckets = new Map<string, ClaraThread[]>()
  for (const project of projects) {
    if (!buckets.has(project.id)) buckets.set(project.id, [])
  }

  const other: ClaraThread[] = []
  for (const thread of threads) {
    const projectID = resolveProjectID(thread, locations)
    const bucket = projectID ? buckets.get(projectID) : undefined
    if (bucket) bucket.push(thread)
    else other.push(thread)
  }

  const groups: ThreadProjectGroup[] = []
  for (const project of projects) {
    const bucket = buckets.get(project.id)
    if (!bucket) continue
    if (bucket.length === 0 && !options?.includeEmptyProjects) continue
    groups.push({
      key: project.id,
      project,
      label: projectLabel(project),
      threads: bucket,
    })
    // A repeated project id has already been emitted once.
    buckets.delete(project.id)
  }

  if (other.length > 0) {
    groups.push({ key: 'other', project: null, label: 'Other', threads: other })
  }

  return groups
}
