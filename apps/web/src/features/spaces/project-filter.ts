import type { ProjectFilter } from '@/lib/project-filter'

export type { ProjectFilter } from '@/lib/project-filter'

/** The projects a forwarded draft may start in, or every project for `null`. */
export function visibleProjects<T extends { id: string }>(
  projects: readonly T[],
  filter: ProjectFilter
): T[] {
  if (filter === null) return [...projects]
  const allowed = new Set(filter)
  return projects.filter((project) => allowed.has(project.id))
}
