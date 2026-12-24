import type { ClaraProject, ClaraSpace } from '@clara/api-contract'
import { locationHostID } from '@/features/projects/project-devices'

/** The active spaces a project can move to. */
export function moveTargets(
  spaces: readonly ClaraSpace[] | undefined,
  project: ClaraProject
): ClaraSpace[] {
  return (spaces ?? []).filter((space) => space.id !== project.spaceID && !space.time.archived)
}

/** Whether a space already has one of the project's folders on the same device. */
export function spaceHasFolder(space: ClaraSpace, project: ClaraProject): boolean {
  const folders = new Set(
    project.locations.flatMap((location) =>
      [location.directory, location.canonical].flatMap((path) =>
        path ? [`${locationHostID(location)}\u0000${path}`] : []
      )
    )
  )
  return space.projects.some((item) =>
    item.locations.some((location) =>
      [location.directory, location.canonical].some(
        (path) => path && folders.has(`${locationHostID(location)}\u0000${path}`)
      )
    )
  )
}
