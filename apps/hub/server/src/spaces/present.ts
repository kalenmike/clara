import type {
  ClaraAvailableProject,
  ClaraHarnessProject,
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpace,
  ClaraSpaceDevice,
} from '@clara/api-contract'
import { harnessHostSummary, resolveHostIDs } from '@clara/shared-types'
import type { HarnessConnection } from '../harness/types.ts'
import type { ProjectLocationState, ProjectRecord, SpaceRecord, SpaceStore } from './store.ts'

export type ProjectConnectionLookup = {
  get(harnessID: string): HarnessConnection | undefined
  hostID(harnessID: string): string | undefined
  onHost(hostID: string): HarnessConnection[]
}

export function connectionLookup(connections: HarnessConnection[]): ProjectConnectionLookup {
  const byHarness = new Map(connections.map((connection) => [connection.harnessId, connection]))
  const hosts = resolveHostIDs(
    connections.map(({ harnessId, host }) => ({ id: harnessId, ...(host ? { host } : {}) }))
  )
  return {
    get: (harnessID) => byHarness.get(harnessID),
    hostID: (harnessID) => hosts.get(harnessID),
    onHost: (hostID) =>
      connections.filter((connection) => hosts.get(connection.harnessId) === hostID),
  }
}

/** The devices of a space, in the order they were added. */
function toSpaceDevices(
  harnessIDs: readonly string[],
  lookup: ProjectConnectionLookup
): ClaraSpaceDevice[] {
  const hostIDs = new Set(harnessIDs.flatMap((id) => lookup.hostID(id) ?? []))
  return [...hostIDs].map((hostID) => {
    const harnesses = lookup.onHost(hostID)
    const hosts = harnesses.flatMap(({ host }) => (host ? [host] : []))
    return {
      hostID,
      name:
        hosts.map((host) => host.hostname?.trim()).find(Boolean) ??
        harnessHostSummary(hosts[0]) ??
        harnesses[0]?.label ??
        hostID,
      type: hosts.some((host) => host.installMethod === 'docker' || host.container)
        ? 'docker'
        : hosts.some((host) => host.installMethod === 'ssh')
          ? 'ssh'
          : 'local',
      online: harnesses.some((harness) => harness.online),
      harnesses: harnesses.map((harness) => ({
        harnessID: harness.harnessId,
        kind: harness.kind,
        label: harness.label,
        online: harness.online,
      })),
    }
  })
}

/** Groups of projects that hold copies of one repository, oldest first. */
function mergeSuggestions(projects: readonly ProjectRecord[]): Array<{ projectIDs: string[] }> {
  const byRepository = new Map<string, Set<string>>()
  for (const { project, locations } of projects) {
    if (project.keepSeparate) continue
    for (const { repositoryKey } of locations) {
      if (!repositoryKey) continue
      const group = byRepository.get(repositoryKey) ?? new Set<string>()
      byRepository.set(repositoryKey, group.add(project.id))
    }
  }
  return [...byRepository.values()].flatMap((group) =>
    group.size > 1 ? [{ projectIDs: [...group] }] : []
  )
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
    ...(record.space.startupScript ? { startupScript: record.space.startupScript } : {}),
    time: {
      created: record.space.createdAt,
      updated: record.space.updatedAt,
      active: record.space.lastActiveAt ?? record.space.updatedAt,
      ...(record.space.archivedAt ? { archived: record.space.archivedAt } : {}),
    },
    ...(record.space.defaultProjectID ? { defaultProjectID: record.space.defaultProjectID } : {}),
    projects,
    devices: toSpaceDevices(record.deviceHarnessIDs, connections),
    mergeSuggestions: mergeSuggestions(record.projects),
  }
}

function toClaraProject(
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
  return {
    id: record.project.id,
    spaceID: record.project.spaceID,
    canonical: record.project.canonical,
    ...(record.project.name ? { name: record.project.name } : {}),
    time: {
      created: record.project.createdAt,
      updated: record.project.updatedAt,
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
    ...(lookup.hostID(location.harnessID) ? { hostID: lookup.hostID(location.harnessID) } : {}),
    online: connection?.online ?? false,
    directory: location.directory,
    ...(location.canonical ? { canonical: location.canonical } : {}),
    ...(location.label ? { label: location.label } : {}),
    harnessProjectIDs,
    linked: harnessProjectIDs.length > 0,
    ...(location.lastSeenAt !== undefined ? { lastSeenAt: location.lastSeenAt } : {}),
    ...(location.snapshot?.vcs ? { vcs: location.snapshot.vcs } : {}),
    ...(location.snapshot?.sandboxes ? { sandboxes: location.snapshot.sandboxes } : {}),
    ...(location.missingSince !== undefined ? { missing: true } : {}),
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
