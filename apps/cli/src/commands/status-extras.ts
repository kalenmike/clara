import { hostname as osHostname } from 'node:os'
import type { PairedAdapterStatus } from '@clara/hub-server/status'
import type { RunnerSnapshot } from '@clara/runner'
import type { AdapterListEntry } from './adapters.ts'
import type { EngineRunnerReport, RunnerProcess } from '../state/runner.ts'
import { version } from '../version.ts'
import { bold, dim } from '../ui/color.ts'
import { formatDuration, stateLabel } from '../ui/index.ts'
import { renderTable, type Column } from '../ui/table.ts'
import { runnerStateCell, type RunnerStateKind } from '../service/status-view.ts'

type AdapterState = 'running' | 'stopped' | 'unknown'

type AdapterStatusRow = {
  key: string
  kind: string
  version: string
  platform: string
  runtime: string
  state: AdapterState
  pid?: number
  uptimeMs?: number
  /** State of the runner serving this adapter's machine. */
  runner?: RunnerStateKind
  /** Number of workspaces the runner serves. */
  workspaces?: number
}

type RunnerStatusRow = {
  key: string
  kind: string
  workspace: string
  /** Every workspace served by this runner process. */
  workspaces?: string[]
  /** Number of workspaces shown in the status table. */
  workspaceCount: number
  version: string
  platform: string
  runtime: string
  state: RunnerStateKind
  pid?: number
  uptimeMs?: number
}

/** Pair every adapter the hub knows with local installs it does not cover. */
export function adapterStatusRows(
  local: readonly AdapterListEntry[],
  paired: readonly PairedAdapterStatus[],
  localHost = osHostname(),
  nowMs = Date.now(),
  runners: readonly RunnerStatusRow[] = []
): AdapterStatusRow[] {
  const rows: AdapterStatusRow[] = paired.map((adapter) => {
    const match = local.find(
      (entry) => entry.kind === adapter.kind && sameHost(entry, adapter.host, localHost)
    )
    const live = match?.state === 'running' ? match.live : undefined
    return {
      key: adapter.id,
      kind: adapter.kind,
      version: adapter.version ?? match?.version ?? '-',
      platform: platformLabel(adapter.host) ?? match?.platform ?? '-',
      runtime: pairedRuntime(adapter.host, localHost),
      state: adapter.online ? 'running' : 'stopped',
      ...(live?.pid ? { pid: live.pid } : {}),
      ...(live?.startedAt ? { uptimeMs: Math.max(0, nowMs - live.startedAt) } : {}),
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
      version: entry.version,
      platform: entry.platform,
      runtime: entry.container ? `container (${entry.container.name})` : 'host',
      state: entry.state,
      ...(live?.pid ? { pid: live.pid } : {}),
      ...(live?.startedAt ? { uptimeMs: Math.max(0, nowMs - live.startedAt) } : {}),
    })
  }

  const machineRunners = runners.filter((runner) => runner.kind !== 'shared')
  for (const row of rows) {
    const matched = machineRunners.filter((runner) => runner.runtime === row.runtime)
    if (matched.length === 0) continue
    row.runner = matched.some((runner) => runner.state === 'live') ? 'live' : 'stale'
    row.workspaces = new Set(
      matched.flatMap((runner) => runner.workspaces ?? [runner.workspace])
    ).size
  }

  return rows.sort((a, b) => a.kind.localeCompare(b.kind) || a.runtime.localeCompare(b.runtime))
}

/** One row per live or stale runner registration, plus the local shared runner. */
export function runnerStatusRows(
  engine: EngineRunnerReport,
  local: RunnerProcess,
  paired: readonly PairedAdapterStatus[] = [],
  localHost = osHostname(),
  sharedVersion = version(),
  nowMs = Date.now()
): RunnerStatusRow[] {
  const groups = new Map<string, RunnerSnapshot[]>()
  for (const runner of engine.runners) {
    const list = groups.get(runner.runnerId) ?? []
    list.push(runner)
    groups.set(runner.runnerId, list)
  }
  const rows: RunnerStatusRow[] = [...groups].map(([runnerId, runners]) =>
    runnerGroupRow(runnerId, runners, paired, localHost)
  )

  const shared = local.running
    ? engine.runners.find(
        (runner) => local.pid !== undefined && runner.runnerId.endsWith(`-${local.pid}`)
      )
    : undefined
  if (shared) {
    const index = rows.findIndex((row) => row.key === shared.runnerId)
    if (index >= 0) rows.splice(index, 1)
  }

  const sharedWorkspaces = shared ? [shared.workspace] : local.workspace ? [local.workspace] : []
  rows.push({
    key: 'shared',
    kind: 'shared',
    workspace: local.workspace ?? shared?.workspace ?? '-',
    workspaces: sharedWorkspaces,
    workspaceCount: sharedWorkspaces.length,
    version: shared?.version ?? sharedVersion,
    platform: shared?.platform ?? `${process.platform}-${process.arch}`,
    runtime: 'host',
    state: !local.running ? 'stopped' : shared ? (shared.live ? 'live' : 'stale') : 'running',
    ...(local.pid !== undefined ? { pid: local.pid } : {}),
    ...(local.startedAt
      ? { uptimeMs: Math.max(0, nowMs - local.startedAt) }
      : shared?.uptimeMs !== null && shared?.uptimeMs !== undefined
        ? { uptimeMs: shared.uptimeMs }
        : {}),
  })

  return rows
}

export function printStatusExtras(
  localAdapters: readonly AdapterListEntry[],
  pairedAdapters: readonly PairedAdapterStatus[],
  localRunner: RunnerProcess,
  engine: EngineRunnerReport,
  runnerRows?: readonly RunnerStatusRow[]
): void {
  console.log('')
  const runners = runnerRows ?? runnerStatusRows(engine, localRunner, pairedAdapters)
  const adapters = adapterStatusRows(
    localAdapters,
    pairedAdapters,
    osHostname(),
    Date.now(),
    runners
  )
  if (adapters.length === 0) {
    console.log(dim('  adapters  none installed'))
  } else {
    console.log(renderTable(adapters, adapterColumns()))
  }

  console.log('')
  if (runners.length === 0) {
    const detail = engine.reachable
      ? 'none registered'
      : `engine registrations unavailable (${engine.error ?? 'engine unreachable'})`
    console.log(`  ${'runner'.padEnd(9)} ${dim(detail)}`)
  } else {
    console.log(renderTable(runners, runnerColumns()))
    if (!engine.reachable) {
      console.log(
        dim(`  runner registrations could not be read (${engine.error ?? 'engine unreachable'})`)
      )
    }
  }
}

function adapterColumns(): Column<AdapterStatusRow>[] {
  return [
    { header: 'ADAPTER', value: (row) => bold(row.kind) },
    {
      header: 'STATE',
      value: (row) => (row.state === 'unknown' ? dim('unknown') : stateLabel(row.state)),
    },
    { header: 'RUNTIME', value: (row) => row.runtime },
    { header: 'VERSION', value: (row) => row.version },
    { header: 'PLATFORM', value: (row) => row.platform },
    { header: 'PID', value: (row) => pidCell(row.pid), align: 'right' },
    {
      header: 'UPTIME',
      value: (row) => uptimeCell(row.uptimeMs),
      align: 'right',
    },
    { header: 'RUNNER', value: (row) => runnerStateCell(row.runner) },
    {
      header: 'WORKSPACES',
      value: (row) => (row.workspaces === undefined ? '-' : String(row.workspaces)),
      align: 'right',
    },
  ]
}

function runnerColumns(): Column<RunnerStatusRow>[] {
  return [
    { header: 'RUNNER', value: (row) => bold(row.kind) },
    { header: 'STATE', value: (row) => runnerStateCell(row.state) },
    { header: 'RUNTIME', value: (row) => row.runtime },
    { header: 'VERSION', value: (row) => row.version },
    { header: 'PLATFORM', value: (row) => row.platform },
    { header: 'PID', value: (row) => pidCell(row.pid), align: 'right' },
    {
      header: 'UPTIME',
      value: (row) => uptimeCell(row.uptimeMs),
      align: 'right',
    },
    { header: 'WORKSPACES', value: (row) => String(row.workspaceCount), align: 'right' },
  ]
}

function runnerGroupRow(
  runnerId: string,
  runners: readonly RunnerSnapshot[],
  paired: readonly PairedAdapterStatus[],
  localHost: string
): RunnerStatusRow {
  const first = runners[0]
  if (!first) throw new Error('a runner group needs at least one registration')
  const kind = runnerOwner(first, paired)
  const adapter = matchingAdapter(kind, first.machine, paired)
  const pid = runnerPid(runnerId)
  const workspaces = runners.map((runner) => runner.workspace)
  return {
    key: runnerId,
    kind,
    workspace: workspaces.length === 1 ? workspaces[0] : `${workspaces.length} workspaces`,
    workspaces,
    workspaceCount: workspaces.length,
    version: first.version ?? adapter?.version ?? '-',
    platform: first.platform ?? platformLabel(adapter?.host) ?? '-',
    runtime: runnerRuntime(first.machine, localHost, adapter),
    state: runners.some((runner) => runner.live) ? 'live' : 'stale',
    ...(pid !== undefined ? { pid } : {}),
    ...(first.uptimeMs !== null ? { uptimeMs: first.uptimeMs } : {}),
  }
}

function runnerOwner(runner: RunnerSnapshot, paired: readonly PairedAdapterStatus[]): string {
  if (runner.harness !== 'clara-runner') return runner.harness
  return (
    paired.find((adapter) => runner.id.startsWith(`clara-runner-${adapter.kind}-`))?.kind ??
    runner.harness
  )
}

function matchingAdapter(
  kind: string,
  machine: string | null,
  paired: readonly PairedAdapterStatus[]
): PairedAdapterStatus | undefined {
  const byKind = paired.filter((adapter) => adapter.kind === kind)
  const exactOnline = byKind.find(
    (adapter) => adapter.online && machine !== null && adapter.host?.hostname === machine
  )
  if (exactOnline) return exactOnline
  const exact = byKind.find((adapter) => machine !== null && adapter.host?.hostname === machine)
  if (exact) return exact
  const online = byKind.filter((adapter) => adapter.online)
  if (online.length === 1) return online[0]
  return byKind.length === 1 ? byKind[0] : undefined
}

function runnerRuntime(
  machine: string | null,
  localHost: string,
  adapter: PairedAdapterStatus | undefined
): string {
  if (!machine) return 'unknown'
  if (machine === localHost) return 'host'
  if (adapter?.host?.container) return `container (${adapter.host.container})`
  return `remote (${machine})`
}

function pairedRuntime(host: PairedAdapterStatus['host'], localHost: string): string {
  if (!host) return 'unknown'
  if (host.container) return `container (${host.container})`
  if (host.hostname && host.hostname !== localHost) return `remote (${host.hostname})`
  return 'host'
}

function platformLabel(host: PairedAdapterStatus['host']): string | undefined {
  const value = [host?.platform, host?.arch].filter(Boolean).join('-')
  return value || undefined
}

function runnerPid(id: string): number | undefined {
  const match = /-(\d+)$/.exec(id)
  return match ? Number(match[1]) : undefined
}

function pidCell(pid: number | undefined): string {
  return pid === undefined ? '-' : String(pid)
}

function uptimeCell(uptimeMs: number | undefined): string {
  return uptimeMs === undefined ? '-' : formatDuration(uptimeMs)
}

function sameHost(
  entry: AdapterListEntry,
  host: PairedAdapterStatus['host'],
  localHost: string
): boolean {
  if (entry.container) return Boolean(host?.container)
  return !host?.container && host?.hostname === localHost
}

function pairedHostKey(host: PairedAdapterStatus['host']): string {
  if (host?.container) return 'container'
  return host?.hostname ?? ''
}

function localHostKey(entry: AdapterListEntry, localHost: string): string {
  return entry.container ? 'container' : localHost
}
