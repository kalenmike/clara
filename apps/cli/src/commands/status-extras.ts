import { hostname as osHostname } from 'node:os'
import type { PanelHarnessLifecycle } from '@clara/shared-types'
import {
  deviceLogPath,
  liveConsumers,
  readDeviceLock,
  readDisabled,
  readManagedRunner,
  type DeviceLock,
  type ManagedRunner,
  type RunnerConsumer,
  type RunnerSnapshot,
} from '@clara/runner'
import type { AdapterListEntry } from './adapter-list.ts'
import type { ClaraPaths } from '../paths.ts'
import { readHubRunnerControl, type HubRunnerControl } from '../runner/hub-control.ts'
import type { EngineRunnerReport } from '../state/runner.ts'
import type { RunnerStateKind } from '../service/status-view.ts'
import type { CliPairedAdapterStatus } from '../status/paired-adapter.ts'

type AdapterState = 'running' | 'stopped' | 'unknown'

export type AdapterStatusRow = {
  key: string
  kind: string
  device: string
  version: string
  expectedVersion?: string
  platform: string
  runtime: string
  state: AdapterState
  running: boolean
  pid?: number
  uptimeMs?: number
  protocolVersion?: number
  outdated?: boolean
  lifecycle?: PanelHarnessLifecycle
}

export type DeviceStatusRow = {
  key: string
  device: string
  runtime: string
  runner?: RunnerStateKind
  connected: boolean
  workspaces?: number
  version?: string
  platform?: string
  pid?: number
  uptimeMs?: number
}

/** Local device state gathered by the command that runs `status`. */
export type LocalDeviceStatus = {
  host: string
  managed?: { pid: number; startedAt: number; workspaces: string[] }
  consumers: readonly RunnerConsumer[]
  hubEnabled: boolean
  engineReachable: boolean
}

/** Device, consumer, and hub control fields shared by every `status --json` role. */
export function statusDeviceJson(
  engine: EngineRunnerReport,
  paired: readonly CliPairedAdapterStatus[],
  local: LocalDeviceStatus,
  paths: ClaraPaths,
  env: NodeJS.ProcessEnv = process.env
): {
  devices: DeviceStatusRow[]
  consumers: RunnerConsumer[]
  device: {
    managed: ManagedRunner | null
    lock: DeviceLock | null
    disabled: string[]
    log: string
  }
  hub: HubRunnerControl
} {
  return {
    devices: deviceStatusRows(engine, paired, local),
    consumers: liveConsumers(env),
    device: {
      managed: readManagedRunner(env) ?? null,
      lock: readDeviceLock(env) ?? null,
      disabled: readDisabled(env),
      log: deviceLogPath(env),
    },
    hub: readHubRunnerControl(paths, env),
  }
}

/** Pair every adapter the hub knows with local installs it does not cover. */
export function adapterStatusRows(
  local: readonly AdapterListEntry[],
  paired: readonly CliPairedAdapterStatus[],
  localHost = osHostname(),
  nowMs = Date.now()
): AdapterStatusRow[] {
  const rows: AdapterStatusRow[] = paired.map((adapter) => {
    const match = local.find(
      (entry) => entry.kind === adapter.kind && sameHost(entry, adapter.host, localHost)
    )
    const live = match?.state === 'running' ? match.live : undefined
    const state = adapter.online ? 'running' : 'stopped'
    const lifecycle = adapter.lifecycle
    return {
      key: adapter.id,
      kind: adapter.kind,
      device: pairedDeviceName(adapter.host, localHost),
      version: adapter.version ?? match?.version ?? '-',
      ...(match?.version ? { expectedVersion: match.version } : {}),
      platform: platformLabel(adapter.host) ?? match?.platform ?? '-',
      runtime: pairedRuntime(adapter.host, localHost),
      state,
      running: lifecycle ? lifecycle.state === 'online' : state === 'running',
      ...(lifecycle ? { lifecycle } : {}),
      ...(live?.pid ? { pid: live.pid } : {}),
      ...(live?.startedAt ? { uptimeMs: Math.max(0, nowMs - live.startedAt) } : {}),
      ...(match?.protocolVersion !== undefined ? { protocolVersion: match.protocolVersion } : {}),
      ...(match?.outdated ? { outdated: true } : {}),
    }
  })

  const covered = new Set(
    paired.map((adapter) => `${adapter.kind}\u0000${pairedHostKey(adapter.host)}`)
  )
  for (const entry of local) {
    const key = `${entry.kind}\u0000${localHostKey(entry, localHost)}`
    if (covered.has(key)) continue
    const live = entry.state === 'running' ? entry.live : undefined
    rows.push({
      key: `local-${entry.kind}`,
      kind: entry.kind,
      device: entry.container ? entry.container.name : localHost,
      version: entry.version,
      expectedVersion: entry.version,
      platform: entry.platform,
      runtime: entry.container ? `container (${entry.container.name})` : 'host',
      state: entry.state,
      running: entry.state === 'running',
      ...(live?.pid ? { pid: live.pid } : {}),
      ...(live?.startedAt ? { uptimeMs: Math.max(0, nowMs - live.startedAt) } : {}),
      ...(entry.protocolVersion !== undefined ? { protocolVersion: entry.protocolVersion } : {}),
      ...(entry.outdated ? { outdated: true } : {}),
    })
  }

  return rows.sort((a, b) => a.kind.localeCompare(b.kind) || a.runtime.localeCompare(b.runtime))
}

/** One row per device, merging runner registrations, adapter pairings, and this host. */
export function deviceStatusRows(
  engine: EngineRunnerReport,
  paired: readonly CliPairedAdapterStatus[],
  local: LocalDeviceStatus,
  nowMs = Date.now()
): DeviceStatusRow[] {
  const groups = groupRunnersByMachine(engine.runners)
  const rows = new Map<string, DeviceStatusRow>()
  const attached = new Set<string>()

  addRunnerRows(rows, attached, groups, paired, local.host)
  addLocalRow(rows, attached, groups.get(local.host) ?? [], paired, local, nowMs)
  addAdapterRows(rows, attached, paired, local.host)

  return [...rows.values()].sort(
    (a, b) => a.device.localeCompare(b.device) || a.key.localeCompare(b.key)
  )
}

function addRunnerRows(
  rows: Map<string, DeviceStatusRow>,
  attached: Set<string>,
  groups: Map<string, RunnerSnapshot[]>,
  paired: readonly CliPairedAdapterStatus[],
  localHost: string
): void {
  for (const [machine, runners] of groups) {
    if (machine === localHost) continue
    const display = runners.find((runner) => runner.live) ?? runners[0]
    if (!display) continue
    const hostAdapters = paired.filter((adapter) => adapter.host?.hostname === machine)
    const matched = matchingAdapters(display, paired)
    for (const adapter of [...matched, ...hostAdapters]) attached.add(adapter.id)
    const fallback =
      matched.find((adapter) => adapter.online) ??
      matched[0] ??
      hostAdapters.find((adapter) => adapter.online) ??
      hostAdapters[0]
    const runtimeAdapter = hostAdapters.find((adapter) => adapter.host?.container) ?? fallback
    const pid = runnerPid(display.runnerId)
    const device = machine || 'unknown'
    const displayVersion = display.version ?? fallback?.version
    const displayPlatform = display.platform ?? platformLabel(fallback?.host)
    const uptimeMs = Math.max(...runners.map((runner) => runner.uptimeMs ?? 0))
    const runnerReporting = runners.some((runner) => runner.live)
    const adapterOnline = [...matched, ...hostAdapters].some((adapter) => adapter.online)
    rows.set(device, {
      key: device,
      device,
      runtime: runnerRuntime(machine, localHost, runtimeAdapter),
      runner: runnerReporting ? 'live' : 'stale',
      connected: runnerReporting || adapterOnline,
      workspaces: new Set(runners.map((runner) => runner.workspace)).size,
      ...(displayVersion ? { version: displayVersion } : {}),
      ...(displayPlatform ? { platform: displayPlatform } : {}),
      ...(pid !== undefined ? { pid } : {}),
      ...(uptimeMs > 0 ? { uptimeMs } : {}),
    })
  }
}

function addLocalRow(
  rows: Map<string, DeviceStatusRow>,
  attached: Set<string>,
  group: readonly RunnerSnapshot[],
  paired: readonly CliPairedAdapterStatus[],
  local: LocalDeviceStatus,
  nowMs: number
): void {
  const localAdapters = paired.filter((adapter) => adapter.host?.hostname === local.host)
  for (const adapter of localAdapters) attached.add(adapter.id)
  const display = group.find((runner) => runner.live) ?? group[0]
  const fallback = localAdapters.find((adapter) => adapter.online) ?? localAdapters[0]
  const active =
    (local.hubEnabled && local.engineReachable) ||
    local.consumers.some((consumer) => consumer.kind === 'adapter') ||
    localAdapters.some((adapter) => adapter.online)
  const managed = local.managed
  const runner: RunnerStateKind | undefined = managed ? 'live' : active ? 'stopped' : undefined
  const localVersion = display?.version ?? fallback?.version
  const localPlatform =
    display?.platform ?? platformLabel(fallback?.host) ?? `${process.platform}-${process.arch}`
  const adapterOnline =
    localAdapters.some((adapter) => adapter.online) ||
    local.consumers.some((consumer) => consumer.kind === 'adapter')
  rows.set(local.host, {
    key: local.host,
    device: local.host,
    runtime: 'host',
    ...(runner ? { runner } : {}),
    connected: Boolean(managed) || adapterOnline,
    ...(managed
      ? {
          workspaces:
            group.length > 0
              ? new Set(group.map((entry) => entry.workspace)).size
              : managed.workspaces.length,
        }
      : {}),
    ...(localVersion ? { version: localVersion } : {}),
    ...(runner === 'live' && localPlatform ? { platform: localPlatform } : {}),
    ...(managed ? { pid: managed.pid } : {}),
    ...(managed && managed.startedAt > 0
      ? { uptimeMs: Math.max(0, nowMs - managed.startedAt) }
      : {}),
  })
}

function addAdapterRows(
  rows: Map<string, DeviceStatusRow>,
  attached: Set<string>,
  paired: readonly CliPairedAdapterStatus[],
  localHost: string
): void {
  for (const adapter of paired) {
    if (attached.has(adapter.id)) continue
    const key = pairedDeviceKey(adapter)
    if (rows.has(key)) continue
    const deviceAdapters = paired.filter(
      (entry) => !attached.has(entry.id) && pairedDeviceKey(entry) === key
    )
    const primary = deviceAdapters.find((entry) => entry.online) ?? deviceAdapters[0]
    if (!primary) continue
    const platform = platformLabel(primary.host)
    const online = deviceAdapters.some((entry) => entry.online)
    rows.set(key, {
      key,
      device: primary.host?.hostname ?? 'unknown',
      runtime: runnerRuntime(primary.host?.hostname ?? null, localHost, primary),
      ...(online ? { runner: 'stopped' as const } : {}),
      connected: online,
      ...(primary.version ? { version: primary.version } : {}),
      ...(platform ? { platform } : {}),
    })
  }
}

function groupRunnersByMachine(runners: readonly RunnerSnapshot[]): Map<string, RunnerSnapshot[]> {
  const groups = new Map<string, RunnerSnapshot[]>()
  for (const runner of runners) {
    const machine = runner.machine ?? ''
    const list = groups.get(machine) ?? []
    list.push(runner)
    groups.set(machine, list)
  }
  return groups
}

/**
 * Adapters that belong to a runner's machine. Named hosts match exactly; a
 * legacy registration without a hostname falls back to the only adapter of the
 * same kind that also has no hostname.
 */
function matchingAdapters(
  runner: RunnerSnapshot,
  paired: readonly CliPairedAdapterStatus[]
): CliPairedAdapterStatus[] {
  const kind = runnerOwner(runner, paired)
  const byKind = paired.filter((adapter) => adapter.kind === kind)
  if (runner.machine) {
    const exact = byKind.filter(
      (adapter) =>
        adapter.host?.hostname === runner.machine ||
        (!adapter.host?.hostname && adapter.host?.container === runner.machine)
    )
    if (exact.length > 0) return exact
  }
  const unnamed = byKind.filter((adapter) => !adapter.host?.hostname)
  return unnamed.length === 1 ? unnamed : []
}

function runnerOwner(runner: RunnerSnapshot, paired: readonly CliPairedAdapterStatus[]): string {
  if (runner.harness !== 'clara-runner') return runner.harness
  return (
    paired.find((adapter) => runner.id.startsWith(`clara-runner-${adapter.kind}-`))?.kind ??
    runner.harness
  )
}

function runnerRuntime(
  machine: string | null,
  localHost: string,
  adapter: CliPairedAdapterStatus | undefined
): string {
  if (!machine) return 'unknown'
  if (machine === localHost) return 'host'
  if (adapter?.host?.container) return `container (${adapter.host.container})`
  return `remote (${machine})`
}

function pairedRuntime(host: CliPairedAdapterStatus['host'], localHost: string): string {
  if (!host) return 'unknown'
  if (host.container) return `container (${host.container})`
  if (host.hostname && host.hostname !== localHost) return `remote (${host.hostname})`
  return 'host'
}

function pairedDeviceName(host: CliPairedAdapterStatus['host'], localHost: string): string {
  if (host?.hostname) return host.hostname
  if (host?.container) return `container (${host.container})`
  return host ? 'unknown' : localHost
}

function platformLabel(host: CliPairedAdapterStatus['host']): string | undefined {
  const value = [host?.platform, host?.arch].filter(Boolean).join('-')
  return value || undefined
}

function pairedDeviceKey(adapter: CliPairedAdapterStatus): string {
  return adapter.host?.hostname ?? 'unknown'
}

function runnerPid(id: string): number | undefined {
  const match = /-(\d+)$/.exec(id)
  return match ? Number(match[1]) : undefined
}

function sameHost(
  entry: AdapterListEntry,
  host: CliPairedAdapterStatus['host'],
  localHost: string
): boolean {
  if (entry.container) return Boolean(host?.container)
  return !host?.container && host?.hostname === localHost
}

function pairedHostKey(host: CliPairedAdapterStatus['host']): string {
  if (host?.container) return 'container'
  return host?.hostname ?? ''
}

function localHostKey(entry: AdapterListEntry, localHost: string): string {
  return entry.container ? 'container' : localHost
}
