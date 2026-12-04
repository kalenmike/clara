import type { ClaraProject, ClaraSpace } from '@clara/api-contract'

function firstLocation(project: ClaraProject) {
  return project.locations[0]
}

function projectDirectory(project: ClaraProject): string | undefined {
  const location = firstLocation(project)
  return location?.canonical ?? location?.directory
}

function firstProjectFolder(space: ClaraSpace): string | undefined {
  const project = space.projects[0]
  return project ? projectDirectory(project)?.split('/').filter(Boolean).pop() : undefined
}

/** The name shown for a space, falling back to its first project folder. */
export function spaceLabel(space: ClaraSpace): string {
  const name = space.name?.trim()
  if (name) return name
  return firstProjectFolder(space) ?? 'Untitled space'
}

/** Short project and location summary for cards and the selector. */
export function spaceProjectSummary(space: ClaraSpace): string {
  const projects = space.projects.length
  const locations = space.projects.reduce((count, project) => count + project.locations.length, 0)
  const harnesses = new Set(
    space.projects.flatMap((project) => project.locations.map((location) => location.harnessID))
  )
  if (projects === 0) return 'No projects'
  if (projects === 1) {
    const directory = projectDirectory(space.projects[0]!)
    if (locations === 1 && directory) {
      return `${space.projects[0]!.locations[0]!.harnessLabel} · ${directory}`
    }
    return `${projects} project · ${locations} ${locations === 1 ? 'location' : 'locations'}`
  }
  return `${projects} projects · ${harnesses.size} ${harnesses.size === 1 ? 'harness' : 'harnesses'}`
}

/** The server's last-activity timestamp, with stable fallbacks for older records. */
export function spaceRecency(space: ClaraSpace): number {
  return space.time.active || space.time.updated || space.time.created
}

function compareSpaces(a: ClaraSpace, b: ClaraSpace): number {
  return (
    spaceRecency(b) - spaceRecency(a) ||
    b.time.updated - a.time.updated ||
    b.time.created - a.time.created ||
    spaceLabel(a).localeCompare(spaceLabel(b))
  )
}

/** Newest activity first. */
export function sortSpacesByRecency(spaces: ClaraSpace[]): ClaraSpace[] {
  return [...spaces].sort(compareSpaces)
}

/**
 * Hide spaces without sessions unless the person asked to show them. Spaces
 * whose session lookup is still unknown stay visible so a failed lookup cannot
 * hide real work, and spaces with an offline or failed harness stay visible
 * because their sessions may simply not have been counted.
 */
export function filterVisibleSpaces(
  spaces: ClaraSpace[],
  hasSessions: ReadonlyMap<string, boolean>,
  showEmpty: boolean,
  incomplete: ReadonlySet<string> = new Set()
): ClaraSpace[] {
  if (showEmpty) return spaces
  return spaces.filter((space) => incomplete.has(space.id) || hasSessions.get(space.id) !== false)
}
