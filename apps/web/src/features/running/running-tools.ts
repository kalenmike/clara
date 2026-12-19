import type {
  ClaraRunningHarness,
  ClaraRunningTool,
  ClaraRunningToolsResponse,
  ClaraSpace,
  ClaraThread,
} from '@clara/api-contract'
import { harnessHostSummary, isSubagentThread } from '@clara/shared-types'
import { projectLabel } from '@/features/projects/project-locations'
import { spaceLabel } from '@/features/spaces/space-list'
import { hostnamesMatch, normalizeHostname } from './local-machine'

export type RunningMachineScope = 'local' | 'remote' | 'all'
export type RunningView = 'commands' | 'tools' | 'threads'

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
  isLocalMachine: boolean
}

export type RunningThreadItem = {
  harnessID: string
  thread: ClaraThread
  device: RunningDevice
  isSubagent: boolean
}

export type RunningToolsSelection = {
  scope: RunningMachineScope
  view: RunningView
  /** Resolved local machine hostname; absent while loading or unavailable. */
  localHostname?: string
}

type RunningCounts = {
  running: number
  waiting: number
}

export type RunningToolsView = {
  active: ClaraRunningTool[]
  waiting: ClaraRunningTool[]
  threads: RunningThreadItem[]
  /** False when an older hub omitted `threads` from the response. */
  threadsAvailable: boolean
  counts: RunningCounts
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
  hubMachineHostname?: string,
  localHostname?: string
): RunningDevice[] {
  const devices = new Map<string, RunningDevice>()
  const hub = normalizeHostname(hubMachineHostname)
  const local = normalizeHostname(localHostname)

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
    const isLocalMachine = Boolean(normalizedHostname && local && normalizedHostname === local)

    const existing = devices.get(key)
    if (existing) {
      existing.harnesses.push(harness)
      offerResources(existing, harness.resources)
      existing.isHubMachine = existing.isHubMachine || isHubMachine
      existing.isLocalMachine = existing.isLocalMachine || isLocalMachine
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
      isLocalMachine,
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
 * Select the rows for the chosen view and machine scope. Local keeps only
 * devices matching the resolved local hostname; Remote drops them; All keeps
 * both with the local machine first. Rows from offline harnesses are always
 * excluded, and Threads view uses only the running Thread snapshots supplied by
 * the hub.
 */
export function selectRunningTools(
  response: ClaraRunningToolsResponse | undefined,
  selection: RunningToolsSelection
): RunningToolsView {
  const devices = response
    ? devicesInScope(
        groupRunningDevices(
          response.harnesses,
          response.hubMachine?.hostname,
          selection.localHostname
        ),
        selection.scope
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

  const waitingThreadIDs = new Map<string, Set<string>>()
  for (const tool of response?.data ?? []) {
    if (tool.status !== 'waiting') continue
    const ids = waitingThreadIDs.get(tool.harnessID) ?? new Set<string>()
    ids.add(tool.thread.id)
    waitingThreadIDs.set(tool.harnessID, ids)
  }

  const threadsAvailable = response?.threads !== undefined
  const threads: RunningThreadItem[] = []
  for (const entry of response?.threads ?? []) {
    if (!allowedHarnessIDs.has(entry.harnessID)) continue
    if (entry.thread.signals?.awaitingInput) continue
    if (waitingThreadIDs.get(entry.harnessID)?.has(entry.thread.id)) continue
    const device = deviceByHarnessID.get(entry.harnessID)
    if (!device) continue
    threads.push({
      harnessID: entry.harnessID,
      thread: entry.thread,
      device,
      isSubagent: isSubagentThread(entry.thread),
    })
  }

  const active: ClaraRunningTool[] = []
  const waiting: ClaraRunningTool[] = []
  let hasNonShellTools = false
  if (selection.view !== 'threads') {
    for (const tool of response?.data ?? []) {
      if (!allowedHarnessIDs.has(tool.harnessID)) continue
      if (tool.kind === 'tool') hasNonShellTools = true
      if (selection.view === 'commands' && tool.kind !== 'command') continue
      if (tool.status === 'waiting') waiting.push(tool)
      else active.push(tool)
    }
    active.sort(compareTools)
    waiting.sort(
      (left, right) => left.startedAt - right.startedAt || left.id.localeCompare(right.id)
    )
  }

  const confirmed = confirmedHarnessIDs(response?.harnesses ?? [])
  const counts: RunningCounts =
    selection.view === 'threads'
      ? { running: threadsAvailable ? threads.length : 0, waiting: 0 }
      : {
          running: active.filter((tool) => confirmed.has(tool.harnessID)).length,
          waiting: waiting.length,
        }

  return {
    active,
    waiting,
    threads,
    threadsAvailable,
    counts,
    devices,
    deviceByHarnessID,
    hasNonShellTools,
  }
}

export function runningToolStatusLabel(tool: ClaraRunningTool, live: boolean): string {
  if (tool.status === 'waiting') {
    return live ? 'Waiting for approval' : 'Waiting for approval · last known'
  }
  if (!live) return 'Last known running'
  return tool.status === 'starting' ? 'Starting' : 'Running'
}

export function runningThreadPathForThread(thread: ClaraThread): string | null {
  const spaceID = thread.spaceID
  if (!spaceID) return null
  return `/s/${encodeURIComponent(spaceID)}/t/${encodeURIComponent(thread.id)}`
}

export function runningThreadPath(tool: ClaraRunningTool): string | null {
  return runningThreadPathForThread(tool.thread)
}

export function runningThreadContext(
  thread: ClaraThread,
  spacesByID: ReadonlyMap<string, ClaraSpace>,
  deviceName?: string
): string | undefined {
  const spaceID = thread.spaceID
  const space = spaceID ? spacesByID.get(spaceID) : undefined
  const project = space?.projects.find((item) => item.id === thread.projectID)
  const parts = [
    deviceName?.trim() || undefined,
    space ? spaceLabel(space) : undefined,
    project ? projectLabel(project) : undefined,
  ].filter((part): part is string => Boolean(part))
  return parts.length > 0 ? parts.join(' · ') : undefined
}

export function runningToolContext(
  tool: ClaraRunningTool,
  spacesByID: ReadonlyMap<string, ClaraSpace>,
  deviceName?: string
): string | undefined {
  return runningThreadContext(tool.thread, spacesByID, deviceName)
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
  scope: RunningMachineScope
): RunningDevice[] {
  if (scope === 'local') {
    return devices.filter((device) => device.isLocalMachine).sort(compareDeviceNames)
  }
  if (scope === 'remote') {
    return devices.filter((device) => !device.isLocalMachine).sort(compareRemoteDevices)
  }
  return [...devices].sort(compareAllDevices)
}

function compareAllDevices(left: RunningDevice, right: RunningDevice): number {
  if (left.isLocalMachine !== right.isLocalMachine) return left.isLocalMachine ? -1 : 1
  return compareRemoteDevices(left, right)
}

function compareRemoteDevices(left: RunningDevice, right: RunningDevice): number {
  if (left.isHubMachine !== right.isHubMachine) return left.isHubMachine ? -1 : 1
  return compareDeviceNames(left, right)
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
