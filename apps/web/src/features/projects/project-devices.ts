import type {
  ClaraHarnessConnection,
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpace,
  ClaraSpaceDevice,
  ClaraThread,
} from '@clara/api-contract'
import { harnessHostSummary } from '@clara/shared-types'
import { isLocationStartable, threadLocation } from '@/features/projects/project-locations'

/** The device a location is on. An older hub reports none, so its harness stands in. */
export function locationHostID(location: ClaraProjectLocation): string {
  return location.hostID ?? `harness:${location.harnessID}`
}

export function harnessHostID(harness: ClaraHarnessConnection): string {
  return harness.hostID ?? `harness:${harness.harnessID}`
}

export type PairedDevice = {
  hostID: string
  name: string
  online: boolean
  harnesses: ClaraHarnessConnection[]
}

/** Every paired device, each with the harnesses that run on it. */
export function pairedDevices(harnesses: readonly ClaraHarnessConnection[]): PairedDevice[] {
  const devices = new Map<string, PairedDevice>()
  for (const harness of harnesses) {
    const hostID = harnessHostID(harness)
    const device = devices.get(hostID)
    if (device) {
      device.harnesses.push(harness)
      device.online ||= harness.online
      continue
    }
    devices.set(hostID, {
      hostID,
      name: harness.host?.hostname ?? harnessHostSummary(harness.host) ?? harness.label,
      online: harness.online,
      harnesses: [harness],
    })
  }
  return [...devices.values()]
}

/** One folder of a project on one device, whatever number of harnesses open it. */
export type ProjectFolder = {
  key: string
  project: ClaraProject
  hostID: string
  deviceName: string
  directory: string
  locations: ClaraProjectLocation[]
}

export function deviceName(
  space: ClaraSpace | null | undefined,
  location: ClaraProjectLocation
): string {
  const hostID = locationHostID(location)
  return (
    space?.devices?.find((device) => device.hostID === hostID)?.name ??
    harnessHostSummary(location.harnessHost) ??
    location.harnessLabel
  )
}

/** Every folder of one project, in the order its locations were added. */
export function projectFolders(
  space: ClaraSpace | null | undefined,
  project: ClaraProject
): ProjectFolder[] {
  const folders = new Map<string, ProjectFolder>()
  for (const location of project.locations) {
    const hostID = locationHostID(location)
    const key = `${project.id}\u0000${hostID}\u0000${location.directory}`
    const folder = folders.get(key)
    if (folder) {
      folder.locations.push(location)
      continue
    }
    folders.set(key, {
      key,
      project,
      hostID,
      deviceName: deviceName(space, location),
      directory: location.directory,
      locations: [location],
    })
  }
  return [...folders.values()]
}

export type DeviceProjects = {
  device: ClaraSpaceDevice
  folders: ProjectFolder[]
}

/**
 * The Space page's view: each device with its projects. Locations on a device
 * the hub no longer lists still get a group, so a project never disappears.
 */
export function spaceDeviceProjects(space: ClaraSpace): DeviceProjects[] {
  const groups = new Map<string, DeviceProjects>()
  for (const device of space.devices ?? []) {
    groups.set(device.hostID, { device, folders: [] })
  }
  for (const project of space.projects) {
    for (const folder of projectFolders(space, project)) {
      const group: DeviceProjects = groups.get(folder.hostID) ?? {
        device: {
          hostID: folder.hostID,
          name: folder.deviceName,
          type: 'local' as const,
          online: folder.locations.some((location) => location.online),
          harnesses: folder.locations.map((location) => ({
            harnessID: location.harnessID,
            kind: location.harnessKind,
            label: location.harnessLabel,
            online: location.online,
          })),
        },
        folders: [],
      }
      groups.set(folder.hostID, group)
      group.folders.push(folder)
    }
  }
  return [...groups.values()]
}

/** The other devices that hold this project. */
export function otherDeviceNames(space: ClaraSpace, folder: ProjectFolder): string[] {
  const names = projectFolders(space, folder.project)
    .filter((item) => item.hostID !== folder.hostID)
    .map((item) => item.deviceName)
  return [...new Set(names)]
}

/** A location that can take a new thread now: linked, online, and not moved away. */
export function canStartIn(location: ClaraProjectLocation): boolean {
  return isLocationStartable(location) && !location.missing
}

/**
 * The harness to use in one folder: the one the draft already runs on, so its
 * model survives, then the one last used there, then the first available.
 */
export function folderLocation(
  folder: ProjectFolder,
  options: { lastLocationID?: string | null; harnessID?: string } = {}
): ClaraProjectLocation | undefined {
  const startable = folder.locations.filter(canStartIn)
  return (
    startable.find((location) => location.harnessID === options.harnessID) ??
    startable.find((location) => location.id === options.lastLocationID) ??
    startable[0]
  )
}

/**
 * Every harness set up for a draft's folder on its own device, online or not,
 * so the model picker can tell an offline harness from one that is not there.
 */
export function draftFolderLocations(
  space: ClaraSpace | null | undefined,
  thread: ClaraThread
): ClaraProjectLocation[] {
  const project = space?.projects.find((item) => item.id === thread.projectID)
  if (!project) return []
  const current = threadLocation(thread, project.locations)
  if (!current) return []
  return project.locations.filter(
    (location) =>
      location.linked &&
      !location.missing &&
      locationHostID(location) === locationHostID(current) &&
      location.directory === current.directory
  )
}
