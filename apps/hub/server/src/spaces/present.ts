import type {
  ClaraAvailableProject,
  ClaraHarnessProject,
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpace,
} from '@clara/api-contract'
import type { HarnessConnection } from '../harness/types.ts'
import type {
  ProjectLocationState,
  ProjectRecord,
  ProjectState,
  SpaceRecord,
  SpaceStore,
} from './store.ts'

export type ProjectConnectionLookup = {
  get(harnessID: string): HarnessConnection | undefined
}

export function connectionLookup(connections: HarnessConnection[]): ProjectConnectionLookup {
  const byHarness = new Map(connections.map((connection) => [connection.harnessId, connection]))
  return { get: (harnessID) => byHarness.get(harnessID) }
}

export function toClaraSpace(
  record: SpaceRecord,
  links: ReturnType<SpaceStore['linksForSpace']>,
  connections: ProjectConnectionLookup
): ClaraSpace {
  const projects = record.projects.map((project) => toClaraProject(project, links, connections))
  const discoveredIcon = record.projects
    .flatMap((project) => project.locations)
    .map((location) => location.snapshot?.icon)
    .find((icon) => icon?.url)
  const icon =
    discoveredIcon || record.space.icon ? { ...discoveredIcon, ...record.space.icon } : undefined
  return {
    id: record.space.id,
    ...(record.space.name ? { name: record.space.name } : {}),
    ...(icon ? { icon } : {}),
    ...(record.space.commands ? { commands: record.space.commands } : {}),
    ...(record.space.startupScript ? { startupScript: record.space.startupScript } : {}),
    time: {
      created: record.space.createdAt,
      updated: record.space.updatedAt,
      active: record.space.lastActiveAt ?? record.space.updatedAt,
      ...(record.space.archivedAt ? { archived: record.space.archivedAt } : {}),
    },
    ...(record.space.defaultProjectID ? { defaultProjectID: record.space.defaultProjectID } : {}),
    projects,
  }
}

export function toClaraProject(
  record: ProjectRecord,
  links: ReturnType<SpaceStore['linksForSpace']>,
  connections: ProjectConnectionLookup
): ClaraProject {
  const byLocation = new Map<string, string[]>()
  for (const link of links) {
    if (!link.location_id) continue
    const current = byLocation.get(link.location_id) ?? []
    current.push(link.harness_project_id)
    byLocation.set(link.location_id, current)
  }
  const locations = record.locations.map((location) =>
    toLocation(location, byLocation.get(location.id) ?? [], connections)
  )
  const discoveredIcon = record.locations
    .map((location) => location.snapshot?.icon)
    .find((icon) => icon?.url)
  const icon =
    discoveredIcon || record.project.icon
      ? { ...discoveredIcon, ...record.project.icon }
      : undefined
  return {
    id: record.project.id,
    spaceID: record.project.spaceID,
    canonical: record.project.canonical,
    ...(record.project.name ? { name: record.project.name } : {}),
    ...(icon ? { icon } : {}),
    ...(record.project.commands ? { commands: record.project.commands } : {}),
    ...(record.project.startupScript ? { startupScript: record.project.startupScript } : {}),
    time: {
      created: record.project.createdAt,
      updated: record.project.updatedAt,
      active: record.project.lastActiveAt ?? record.project.updatedAt,
      ...(record.project.archivedAt ? { archived: record.project.archivedAt } : {}),
    },
    ...(record.project.defaultLocationID
      ? { defaultLocationID: record.project.defaultLocationID }
      : {}),
    locations,
  }
}

function toLocation(
  location: ProjectLocationState,
  harnessProjectIDs: string[],
  lookup: ProjectConnectionLookup
): ClaraProjectLocation {
  const connection = lookup.get(location.harnessID)
  return {
    id: location.id,
    projectID: location.projectID,
    harnessID: location.harnessID,
    harnessKind: connection?.kind ?? '',
    harnessLabel: connection?.label ?? location.harnessID,
    ...(connection?.host ? { harnessHost: connection.host } : {}),
    online: connection?.online ?? false,
    directory: location.directory,
    ...(location.canonical ? { canonical: location.canonical } : {}),
    ...(location.label ? { label: location.label } : {}),
    harnessProjectIDs,
    linked: harnessProjectIDs.length > 0,
    ...(location.lastSeenAt !== undefined ? { lastSeenAt: location.lastSeenAt } : {}),
    ...(location.snapshot?.vcs ? { vcs: location.snapshot.vcs } : {}),
    ...(location.snapshot?.sandboxes ? { sandboxes: location.snapshot.sandboxes } : {}),
  }
}

export function toAvailableProject(
  connection: Pick<HarnessConnection, 'kind' | 'label' | 'harnessId'>,
  project: Pick<ClaraHarnessProject, 'id' | 'canonical' | 'name' | 'vcs'>
): ClaraAvailableProject {
  return {
    harnessID: connection.harnessId,
    harnessLabel: connection.label,
    harnessKind: connection.kind,
    harnessProjectID: project.id,
    canonical: project.canonical,
    ...(project.name ? { name: project.name } : {}),
    ...(project.vcs ? { vcs: project.vcs } : {}),
  }
}

/** A project's own display name, falling back to the canonical directory. */
export function projectLabel(project: ProjectState): string {
  return project.name?.trim() || project.canonical
}
