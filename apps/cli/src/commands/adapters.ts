import { join } from 'node:path'
import {
  detectAdapterTarget,
  UnsupportedPlatformError,
  type AdapterTarget,
} from '@clara/adapter-artifact'
import { HARNESS_PROTOCOL_VERSION, isHarnessProtocolOutdated } from '@clara/harness-protocol'
import { ADAPTER_KINDS } from '../adapters/registry.ts'
import { createRegistrySet, resolveAdapter } from '../registry/set.ts'
import {
  adapterEnv,
  adapterRuntimeState,
  readAdapterRecords,
  type AdapterInstallRecord,
  type AdapterRuntimeState,
} from '../adapters/state.ts'
import { readAdapterLiveState, type AdapterLiveState } from '../adapters/live.ts'
import { readContainerLiveState, runDocker } from '../adapters/container.ts'
import { resolvePaths } from '../paths.ts'
import { dim, green } from '../ui/color.ts'
import { formatBytes, heading, muted, stateLabel, warn } from '../ui/index.ts'
import { startSpinner } from '../ui/spinner.ts'
import { renderTable } from '../ui/table.ts'
import { parseAdapterArgs } from './adapter-args.ts'
import { runAdapterInstall, runAdapterRemove, runAdapterUpgrade } from './adapter-install.ts'
import { runAdapterControl, type AdapterControlAction } from './adapter-control.ts'

const CONTROL = new Set<AdapterControlAction>(['start', 'stop', 'status', 'logs', 'verify'])

const HELP = `${heading('Clara adapter management')}

Usage:
  clara adapter search [--all] [--json]
  clara adapter list [--json]
  clara adapter install <kind>[@version] [--registry <id>] [--pair <code>] [--transport local|relay|docker] [--ws-url <url>] [--from <path>] [--container <name>] [--reuse-pairing] [--no-start]
  clara adapter upgrade [kind] [--registry <id>] [--no-start] [--json]
  clara adapter remove <kind> [--purge]
  clara adapter start|stop|status|logs <kind> [options]
  clara adapter verify <kind> [--directory <path>] [--write] [--json]
  clara pair adapter --harness <kind> [--transport local|relay|docker] [--ws-url <url>] [--install]

Kinds: ${ADAPTER_KINDS.join(', ')}

Adapter binaries are downloaded from the configured registry sources only when
you ask for one. ${muted('Run `clara adapter search` to see published versions.')}
Pass ${muted('--all')} to include shadowed candidates from other sources, or
${muted('--from')} to install a package or dist directory built in a checkout.
Pass ${muted('--container')} to record an adapter that already runs in Docker; the
host command then reaches it with ${muted('docker exec')} and never writes a pid.`

export async function runAdapters(args: readonly string[]): Promise<number> {
  const [sub = '', ...rest] = args
  if (sub === '' || sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(HELP)
    return 0
  }
  if (sub === 'search') return runAdapterSearch(rest)
  if (sub === 'list') return runAdapterList(rest)
  if (sub === 'install') return runAdapterInstall(rest)
  if (sub === 'upgrade') return runAdapterUpgrade(rest)
  if (sub === 'remove') return runAdapterRemove(rest)
  if (CONTROL.has(sub as AdapterControlAction)) {
    return runAdapterControl(sub as AdapterControlAction, rest)
  }
  throw new Error(`unknown adapter command: ${sub} (try \`clara adapter --help\`)`)
}

type AdapterSearchRow = {
  kind: string
  version: string
  source: string
  provider: string
  size?: number
  targets: number
  target: boolean
  shadowed: boolean
  error?: string
}

/** `clara adapter search` lists the winning candidate for every known kind. */
export async function runAdapterSearch(args: readonly string[]): Promise<number> {
  const parsed = parseAdapterArgs(args)
  if (parsed.values.length > 0) throw new Error(`usage: clara adapter search [--all] [--json]`)
  const json = parsed.flags.has('--json')
  const all = parsed.flags.has('--all')
  const target = hostTarget()
  const spinner =
    json || !process.stdout.isTTY ? undefined : startSpinner('Reading the registry sources')
  const set = createRegistrySet()
  let reachable: boolean
  const rows: AdapterSearchRow[] = []
  let sources: string[] = []
  try {
    const status = await set.status()
    sources = status.map((entry) => entry.source)
    reachable = status.some((entry) => entry.status !== 'unreachable')
    for (const kind of ADAPTER_KINDS) {
      const resolution = await resolveAdapter(set, {
        kind,
        ...(target ? { target } : {}),
      })
      const candidates = all
        ? resolution.candidates
        : resolution.candidate
          ? [resolution.candidate]
          : []
      if (candidates.length === 0) {
        rows.push({
          kind,
          version: '-',
          source: '-',
          provider: 'clara',
          targets: 0,
          target: false,
          shadowed: false,
          error: 'not published',
        })
        continue
      }
      for (const candidate of candidates) {
        const artifact = target
          ? candidate.artifacts[target]
          : Object.values(candidate.artifacts)[0]
        rows.push({
          kind,
          version: candidate.version,
          source: candidate.source,
          provider: candidate.provider ?? 'clara',
          ...(artifact?.size !== undefined ? { size: artifact.size } : {}),
          targets: Object.keys(candidate.artifacts).length,
          target: Boolean(target && candidate.artifacts[target]),
          shadowed: Boolean(candidate.shadowedBy),
          ...(target && !candidate.artifacts[target]
            ? { error: `no build for ${hostLabel()}` }
            : {}),
          ...(candidate.shadowedBy
            ? {
                error: `shadowed by ${candidate.shadowedBy.source} ${candidate.shadowedBy.version}`,
              }
            : {}),
        })
      }
    }
  } catch (cause) {
    spinner?.fail('The registry sources could not be read')
    if (json) {
      console.log(
        JSON.stringify({ schemaVersion: 1, sources, entries: [], error: errorText(cause) }, null, 2)
      )
    } else {
      console.error(warn(errorText(cause)))
    }
    return 1
  }

  const report = {
    schemaVersion: 1,
    sources,
    ...(target ? { target } : {}),
    entries: rows,
  }
  if (json) {
    console.log(JSON.stringify(report, null, 2))
    return reachable ? 0 : 1
  }
  if (spinner) spinner.succeed(`Read ${sources.length} registry source(s)`)
  else console.log(muted(`Read ${sources.length} registry source(s)`))
  console.log(
    renderTable(rows, [
      { header: 'KIND', value: (row) => row.kind },
      { header: 'VERSION', value: (row) => row.version },
      { header: 'SOURCE', value: (row) => row.source },
      { header: 'PROVIDER', value: (row) => row.provider },
      {
        header: 'SIZE',
        value: (row) => (row.size !== undefined ? formatBytes(row.size) : '-'),
        align: 'right',
      },
      { header: 'TARGETS', value: (row) => String(row.targets), align: 'right' },
      {
        header: 'NOTES',
        value: (row) =>
          row.error ? row.error : row.target ? (target ?? '') : `no build for ${hostLabel()}`,
      },
    ])
  )
  if (!reachable) {
    console.error(warn('No registry source could be reached. Check the URL or your network.'))
    return 1
  }
  return 0
}

/** `clara adapter list` shows downloaded adapters and their reported state. */
export async function runAdapterList(args: readonly string[]): Promise<number> {
  const parsed = parseAdapterArgs(args)
  if (parsed.values.length > 0) throw new Error(`usage: clara adapter list [--json]`)
  const paths = resolvePaths()
  const entries = adapterListReport(paths)

  if (parsed.flags.has('--json')) {
    console.log(JSON.stringify({ schemaVersion: 1, adapters: entries }, null, 2))
    return 0
  }
  if (entries.length === 0) {
    console.log('No adapters are installed.')
    console.log(muted('Run `clara adapter search` to see published releases.'))
    return 0
  }

  console.log(
    renderTable(entries, [
      { header: 'KIND', value: (row) => row.kind },
      { header: 'VERSION', value: (row) => row.version },
      { header: 'REGISTRY', value: (row) => row.registryId ?? '-' },
      {
        header: 'PROTOCOL',
        value: (row) =>
          row.protocolVersion === undefined ? dim('unknown') : String(row.protocolVersion),
      },
      { header: 'PLATFORM', value: (row) => row.platform },
      { header: 'CONTAINER', value: (row) => row.container?.name ?? '-' },
      { header: 'STATE', value: (row) => runtimeLabel(row.state) },
      { header: 'PAIRED', value: (row) => (row.pairedAt ? green('yes') : dim('no')) },
    ])
  )
  if (entries.some((entry) => !entry.container)) {
    console.log(muted(`Installed under ${join(paths.dataDir, 'adapters')}`))
  }
  for (const entry of entries) {
    if (entry.lastError) console.log(warn(`${entry.kind}: ${entry.lastError}`))
  }
  for (const entry of entries) {
    if (!entry.outdated) continue
    const reported = entry.protocolVersion === undefined ? 'unknown' : String(entry.protocolVersion)
    console.log(
      warn(
        `${entry.kind}: adapter reports harness protocol ${reported}; Clara requires ${HARNESS_PROTOCOL_VERSION}. Run \`clara adapter upgrade ${entry.kind}\` to update it.`
      )
    )
  }
  return 0
}

export type AdapterListEntry = AdapterInstallRecord & {
  state: AdapterRuntimeState
  live?: AdapterLiveState
  /** The Clara Harness Protocol the adapter last reported in `state.json`. */
  protocolVersion?: number
  /** True when the adapter reports an older protocol than Clara's contract. */
  outdated: boolean
}

/** Installed adapters plus their best-effort process state; reusable by `clara ps`. */
export function adapterListReport(
  paths: ReturnType<typeof resolvePaths> = resolvePaths()
): AdapterListEntry[] {
  const state = readAdapterRecords(paths)
  return ADAPTER_KINDS.flatMap((kind) => {
    const record = state.adapters[kind]
    if (!record) return []
    const live = record.container
      ? readContainerLiveState(record.container, runDocker)
      : readAdapterLiveState(kind, paths)
    const protocolVersion = live?.protocolVersion
    return [
      {
        ...record,
        state: adapterRuntimeState(kind, {
          env: adapterEnv(paths, kind),
          ...(record.container ? { container: record.container.name } : {}),
        }),
        ...(live ? { live } : {}),
        ...(protocolVersion !== undefined ? { protocolVersion } : {}),
        outdated: live !== undefined && isHarnessProtocolOutdated(protocolVersion),
      },
    ]
  })
}

function runtimeLabel(runtime: ReturnType<typeof adapterRuntimeState>): string {
  if (runtime === 'running') return stateLabel('running')
  if (runtime === 'stopped') return stateLabel('stopped')
  return dim('unknown')
}

function hostTarget(): AdapterTarget | undefined {
  try {
    return detectAdapterTarget()
  } catch (cause) {
    if (cause instanceof UnsupportedPlatformError) return undefined
    throw cause
  }
}

function hostLabel(): string {
  return `${process.platform}-${process.arch}`
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
