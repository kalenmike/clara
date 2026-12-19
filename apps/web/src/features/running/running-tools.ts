import type {
  ClaraRunningHarness,
  ClaraRunningTool,
  ClaraRunningToolsResponse,
  ClaraSpace,
} from '@clara/api-contract'
import { harnessHostSummary } from '@clara/shared-types'
import { projectLabel } from '@/features/projects/project-locations'
import { spaceLabel } from '@/features/spaces/space-list'
import { hostnamesMatch, normalizeHostname } from './local-machine'

export type RunningMachineScope = 'local' | 'remote'

type RunningDeviceConnection = 'local' | 'ssh' | 'docker'
type RunningDeviceStatus = 'online' | 'error'
type RunningDeviceResources = NonNullable<ClaraRunningHarness['resources']>

/** One machine or container that online adapters report for a scope. */
export type RunningDevice = {
  /** Stable grouping key: normalized host + install method, or the harness id alone. */
  key: string
  /** Display name: the host report, a host summary, a legacy summary, or the label. */
  hostname: string
  normalizedHostname?: string
  connectionType: RunningDeviceConnection
  status: RunningDeviceStatus
  harnesses: ClaraRunningHarness[]
  /** The newest live sample reported by any adapter on this device. */
  resources?: RunningDeviceResources
  isHubMachine: boolean
}

export type RunningToolsSelection = {
  scope: RunningMachineScope
  /** Keep non-shell tool calls as well as commands. */
  includeTools: boolean
  /** Resolved local machine hostname; absent while loading or unavailable. */
  localHostname?: string
}

export type RunningToolsView = {
  active: ClaraRunningTool[]
  waiting: ClaraRunningTool[]
  /** Devices in the selected scope, ordered for display. */
  devices: RunningDevice[]
  deviceByHarnessID: Map<string, RunningDevice>
  hasNonShellTools: boolean
}

/**
 * The count behind the sidebar badge: confirmed shell commands on this
 * machine. Other tools, approvals, remote devices, and last-known rows from an
 * offline or failed harness do not consume a slot. Loading or unavailable
 * local scope counts zero.
 */
export function countRunningCommands(
  response: ClaraRunningToolsResponse | undefined,
  localHostname: string | undefined
): number {
  if (!response) return 0
  const local = normalizeHostname(localHostname)
  if (!local) return 0
  const liveLocalHarnessIDs = new Set(
    response.harnesses
      .filter(
        (harness) =>
          harness.online && harness.ok && hostnamesMatch(harness.hostInfo?.hostname, local)
      )
      .map((harness) => harness.harnessID)
  )
  return response.data.filter(
    (tool) =>
      tool.kind === 'command' &&
      tool.status !== 'waiting' &&
      liveLocalHarnessIDs.has(tool.harnessID)
  ).length
}

/**
 * Group online harnesses into the machines or containers running them.
 * Adapters on the same normalized hostname and install method share a card;
 * an adapter with no hostname gets a card of its own named by its summary or
 * label. Offline harnesses are omitted from devices and rows.
 */
export function groupRunningDevices(
  harnesses: readonly ClaraRunningHarness[],
  hubMachineHostname?: string
): RunningDevice[] {
  const devices = new Map<string, RunningDevice>()
  const hub = normalizeHostname(hubMachineHostname)

  for (const harness of harnesses) {
    if (!harness.online) continue
    const hostInfo = harness.hostInfo
    const rawHostname = hostInfo?.hostname?.trim()
    const normalizedHostname = normalizeHostname(rawHostname)
    const connectionType = hostInfo?.installMethod ?? 'local'
    const key = normalizedHostname
      ? `host:${normalizedHostname}:${connectionType}`
      : `harness:${harness.harnessID}`
    const hostname =
      rawHostname && rawHostname.length > 0
        ? rawHostname
        : (harnessHostSummary(hostInfo) ?? harness.host?.trim() ?? harness.label)
    const isHubMachine = Boolean(normalizedHostname && hub && normalizedHostname === hub)

    const existing = devices.get(key)
    if (existing) {
      existing.harnesses.push(harness)
      offerResources(existing, harness.resources)
      existing.isHubMachine = existing.isHubMachine || isHubMachine
      continue
    }

    const device: RunningDevice = {
      key,
      hostname,
      ...(normalizedHostname ? { normalizedHostname } : {}),
      connectionType,
      status: 'error',
      harnesses: [harness],
      isHubMachine,
    }
    offerResources(device, harness.resources)
    devices.set(key, device)
  }

  const result = [...devices.values()]
  for (const device of result) {
    device.status = device.resources ? 'online' : 'error'
  }
  return result.sort(compareDeviceNames)
}

/**
 * Select active and waiting tools for the chosen machine scope. Local keeps
 * only devices matching the resolved local hostname; Remote drops them and
 * orders the hub machine first, then devices by display name. Rows from
 * offline harnesses are always excluded.
 */
export function selectRunningTools(
  response: ClaraRunningToolsResponse | undefined,
  selection: RunningToolsSelection
): RunningToolsView {
  const devices = response
    ? devicesInScope(
        groupRunningDevices(response.harnesses, response.hubMachine?.hostname),
        selection.scope,
        selection.localHostname
      )
    : []
  const deviceByHarnessID = new Map<string, RunningDevice>()
  const allowedHarnessIDs = new Set<string>()
  for (const device of devices) {
    for (const harness of device.harnesses) {
      deviceByHarnessID.set(harness.harnessID, device)
      allowedHarnessIDs.add(harness.harnessID)
    }
  }

  const active: ClaraRunningTool[] = []
  const waiting: ClaraRunningTool[] = []
  let hasNonShellTools = false
  for (const tool of response?.data ?? []) {
    if (!allowedHarnessIDs.has(tool.harnessID)) continue
    if (tool.kind === 'tool') hasNonShellTools = true
    if (!selection.includeTools && tool.kind !== 'command') continue
    if (tool.status === 'waiting') waiting.push(tool)
    else active.push(tool)
  }
  active.sort(compareTools)
  waiting.sort((left, right) => left.startedAt - right.startedAt || left.id.localeCompare(right.id))

  return { active, waiting, devices, deviceByHarnessID, hasNonShellTools }
}

export function runningToolStatusLabel(tool: ClaraRunningTool, live: boolean): string {
  if (tool.status === 'waiting') {
    return live ? 'Waiting for approval' : 'Waiting for approval · last known'
  }
  if (!live) return 'Last known running'
  return tool.status === 'starting' ? 'Starting' : 'Running'
}

export function runningThreadPath(tool: ClaraRunningTool): string | null {
  const spaceID = tool.thread.spaceID
  if (!spaceID) return null
  return `/s/${encodeURIComponent(spaceID)}/t/${encodeURIComponent(tool.thread.id)}`
}

export function runningToolContext(
  tool: ClaraRunningTool,
  spacesByID: ReadonlyMap<string, ClaraSpace>,
  deviceName?: string
): string | undefined {
  const spaceID = tool.thread.spaceID
  const space = spaceID ? spacesByID.get(spaceID) : undefined
  const project = space?.projects.find((item) => item.id === tool.thread.projectID)
  const parts = [
    deviceName?.trim() || undefined,
    space ? spaceLabel(space) : undefined,
    project ? projectLabel(project) : undefined,
  ].filter((part): part is string => Boolean(part))
  return parts.length > 0 ? parts.join(' · ') : undefined
}

export function harnessLabel(harnesses: readonly ClaraRunningHarness[], harnessID: string): string {
  const harness = harnesses.find((item) => item.harnessID === harnessID)
  if (!harness) return harnessID
  const host = harnessHostSummary(harness.hostInfo) ?? harness.host?.trim()
  return host ? `${harness.label} · ${host}` : harness.label
}

/** Harnesses whose snapshot succeeded, so their rows are confirmed live. */
export function confirmedHarnessIDs(harnesses: readonly ClaraRunningHarness[]): Set<string> {
  return new Set(harnesses.filter((item) => item.online && item.ok).map((item) => item.harnessID))
}

function devicesInScope(
  devices: readonly RunningDevice[],
  scope: RunningMachineScope,
  localHostname: string | undefined
): RunningDevice[] {
  const local = normalizeHostname(localHostname)
  if (scope === 'local') {
    if (!local) return []
    return devices.filter((device) => device.normalizedHostname === local).sort(compareDeviceNames)
  }

  return devices
    .filter((device) => !local || device.normalizedHostname !== local)
    .sort((left, right) => {
      if (left.isHubMachine !== right.isHubMachine) return left.isHubMachine ? -1 : 1
      return compareDeviceNames(left, right)
    })
}

function compareDeviceNames(left: RunningDevice, right: RunningDevice): number {
  return (
    left.hostname.toLowerCase().localeCompare(right.hostname.toLowerCase()) ||
    left.key.localeCompare(right.key)
  )
}

function offerResources(device: RunningDevice, sample: RunningDeviceResources | undefined): void {
  if (!sample) return
  if (!device.resources || isNewerSample(sample, device.resources)) {
    device.resources = sample
  }
}

function isNewerSample(next: RunningDeviceResources, current: RunningDeviceResources): boolean {
  const nextTime = Date.parse(next.sampledAt)
  const currentTime = Date.parse(current.sampledAt)
  if (Number.isNaN(nextTime)) return false
  if (Number.isNaN(currentTime)) return true
  return nextTime > currentTime
}

function compareTools(left: ClaraRunningTool, right: ClaraRunningTool): number {
  return (
    Number(right.kind === 'command') - Number(left.kind === 'command') ||
    left.startedAt - right.startedAt ||
    left.id.localeCompare(right.id)
  )
}
