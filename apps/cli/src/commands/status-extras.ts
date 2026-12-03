import { hostname as osHostname } from 'node:os'
import type { PairedAdapterStatus } from '@clara/hub-server/status'
import type { AdapterListEntry } from './adapters.ts'
import type { EngineRunnerReport, RunnerProcess } from '../state/runner.ts'
import { bold, dim, green, yellow } from '../ui/color.ts'
import { formatDuration, stateLabel } from '../ui/index.ts'
import { symbols } from '../ui/symbols.ts'
import { renderTable, type Column } from '../ui/table.ts'

type AdapterState = 'running' | 'stopped' | 'unknown'

type AdapterStatusRow = {
  key: string
  kind: string
  version: string
  platform: string
  runtime: string
  state: AdapterState
}

type RunnerState = 'live' | 'stale' | 'running'

type RunnerStatusRow = {
  key: string
  kind: string
  workspace: string
  platform: string
  runtime: string
  state: RunnerState
  ageMs?: number
}

/** Pair every adapter the hub knows with local installs it does not cover. */
export function adapterStatusRows(
  local: readonly AdapterListEntry[],
  paired: readonly PairedAdapterStatus[],
  localHost = osHostname()
): AdapterStatusRow[] {
  const rows: AdapterStatusRow[] = paired.map((adapter) => {
    const match = local.find(
      (entry) => entry.kind === adapter.kind && sameHost(entry, adapter.host, localHost)
    )
    return {
      key: adapter.id,
      kind: adapter.kind,
      version: adapter.version ?? match?.version ?? '-',
      platform: platformLabel(adapter.host) ?? match?.platform ?? '-',
      runtime: pairedRuntime(adapter.host, localHost),
      state: adapter.online ? 'running' : 'stopped',
    }
  })

  const covered = new Set(
    paired.map((adapter) => `${adapter.kind}\u0000${pairedHostKey(adapter.host)}`)
  )
  for (const entry of local) {
    const key = `${entry.kind}\u0000${localHostKey(entry, localHost)}`
    if (covered.has(key)) continue
    rows.push({
      key: `local-${entry.kind}`,
      kind: entry.kind,
      version: entry.version,
      platform: entry.platform,
      runtime: entry.container ? `container (${entry.container.name})` : 'host',
      state: entry.state,
    })
  }

  return rows.sort((a, b) => a.kind.localeCompare(b.kind) || a.runtime.localeCompare(b.runtime))
}

/** One row per live or stale runner registration, plus an unregistered local run. */
export function runnerStatusRows(
  engine: EngineRunnerReport,
  local: RunnerProcess,
  localHost = osHostname()
): RunnerStatusRow[] {
  const rows: RunnerStatusRow[] = engine.runners.map((runner) => ({
    key: runner.id,
    kind: runner.harness,
    workspace: runner.workspace,
    platform: runner.platform ?? '-',
    runtime: machineRuntime(runner.machine, localHost),
    state: runner.live ? 'live' : 'stale',
    ageMs: runner.ageMs,
  }))

  if (local.running) {
    const represented = engine.runners.some(
      (runner) => runner.machine === localHost && runner.workspace === local.workspace
    )
    if (!represented) {
      rows.push({
        key: 'local',
        kind: 'clara',
        workspace: local.workspace ?? '-',
        platform: `${process.platform}-${process.arch}`,
        runtime: 'host',
        state: 'running',
      })
    }
  }

  return rows
}

export function printStatusExtras(
  localAdapters: readonly AdapterListEntry[],
  pairedAdapters: readonly PairedAdapterStatus[],
  localRunner: RunnerProcess,
  engine: EngineRunnerReport
): void {
  console.log('')
  const adapters = adapterStatusRows(localAdapters, pairedAdapters)
  if (adapters.length === 0) {
    console.log(dim('  adapters  none installed'))
  } else {
    console.log(`  ${bold('ADAPTERS')}`)
    console.log(renderTable(adapters, adapterColumns()))
  }

  const runners = runnerStatusRows(engine, localRunner)
  if (runners.length === 0) {
    const detail = engine.reachable
      ? 'none registered'
      : `engine registrations unavailable (${engine.error ?? 'engine unreachable'})`
    console.log(`  ${'runner'.padEnd(9)} ${dim(detail)}`)
  } else {
    console.log(`  ${bold('RUNNERS')}`)
    console.log(renderTable(runners, runnerColumns()))
    if (!engine.reachable) {
      console.log(
        dim(`  runner registrations could not be read (${engine.error ?? 'engine unreachable'})`)
      )
    }
  }
  if (!localRunner.running) console.log(dim('  shared runner stopped'))
}

function adapterColumns(): Column<AdapterStatusRow>[] {
  return [
    { header: 'KIND', value: (row) => bold(row.kind) },
    { header: 'VERSION', value: (row) => row.version },
    { header: 'PLATFORM', value: (row) => row.platform },
    { header: 'RUNTIME', value: (row) => row.runtime },
    {
      header: 'STATE',
      value: (row) => (row.state === 'unknown' ? dim('unknown') : stateLabel(row.state)),
    },
  ]
}

function runnerColumns(): Column<RunnerStatusRow>[] {
  return [
    { header: 'KIND', value: (row) => bold(row.kind) },
    { header: 'WORKSPACE', value: (row) => row.workspace },
    { header: 'PLATFORM', value: (row) => row.platform },
    { header: 'RUNTIME', value: (row) => row.runtime },
    { header: 'STATE', value: (row) => runnerState(row.state) },
    {
      header: 'AGE',
      value: (row) => (row.ageMs === undefined ? '-' : formatDuration(row.ageMs)),
      align: 'right',
    },
  ]
}

function runnerState(state: RunnerState): string {
  if (state === 'live') return `${green(symbols.dot)} ${green('live')}`
  if (state === 'stale') return `${yellow(symbols.dot)} ${yellow('stale')}`
  return `${green(symbols.dot)} ${green('running')}`
}

function pairedRuntime(host: PairedAdapterStatus['host'], localHost: string): string {
  if (!host) return 'unknown'
  if (host.container) return `container (${host.container})`
  if (host.hostname && host.hostname !== localHost) return `remote (${host.hostname})`
  return 'host'
}

function machineRuntime(machine: string | null, localHost: string): string {
  if (!machine) return 'unknown'
  return machine === localHost ? 'host' : `remote (${machine})`
}

function platformLabel(host: PairedAdapterStatus['host']): string | undefined {
  const value = [host?.platform, host?.arch].filter(Boolean).join('-')
  return value || undefined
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
