import type { ClaraProject } from '@clara/api-contract'

function workspaceLabel(project: ClaraProject): string | undefined {
  const workspace = project.workspaces[0]
  const directory = workspace?.canonical ?? workspace?.directory
  return directory?.split('/').filter(Boolean).pop()
}

/** The name shown for a project, falling back to its first workspace folder. */
export function projectLabel(project: ClaraProject): string {
  const name = project.name?.trim()
  if (name) return name
  return workspaceLabel(project) ?? 'Untitled project'
}

/** Short workspace summary for cards and the selector. */
export function projectWorkspaceSummary(project: ClaraProject): string {
  const directories = new Set(
    project.workspaces.map((workspace) => (workspace.canonical ?? workspace.directory).trim())
  )
  const harnesses = new Set(project.workspaces.map((workspace) => workspace.harnessID))
  if (directories.size === 0) return 'No workspaces'
  if (directories.size === 1) {
    if (harnesses.size > 1) return `1 workspace · ${harnesses.size} harnesses`
    const workspace = project.workspaces[0]
    return workspace ? `${workspace.harnessLabel} · ${workspace.directory}` : '1 workspace'
  }
  return `${directories.size} workspaces · ${harnesses.size} ${harnesses.size === 1 ? 'harness' : 'harnesses'}`
}

/** The server's last-activity timestamp, with stable fallbacks for older records. */
export function projectRecency(project: ClaraProject): number {
  return project.time.active || project.time.updated || project.time.created
}

function compareProjects(a: ClaraProject, b: ClaraProject): number {
  return (
    projectRecency(b) - projectRecency(a) ||
    b.time.updated - a.time.updated ||
    b.time.created - a.time.created ||
    projectLabel(a).localeCompare(projectLabel(b))
  )
}

/** Newest activity first. */
export function sortProjectsByRecency(projects: ClaraProject[]): ClaraProject[] {
  return [...projects].sort(compareProjects)
}

/**
 * Hide projects without sessions unless the person asked to show them. Projects
 * whose session lookup is still unknown stay visible so a failed lookup cannot
 * hide real work, and projects with an offline or failed harness stay visible
 * because their sessions may simply not have been counted.
 */
export function filterVisibleProjects(
  projects: ClaraProject[],
  hasSessions: ReadonlyMap<string, boolean>,
  showEmpty: boolean,
  incomplete: ReadonlySet<string> = new Set()
): ClaraProject[] {
  if (showEmpty) return projects
  return projects.filter(
    (project) => incomplete.has(project.id) || hasSessions.get(project.id) !== false
  )
}
