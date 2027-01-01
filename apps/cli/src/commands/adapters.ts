import { join } from 'node:path'
import {
  detectAdapterTarget,
  UnsupportedPlatformError,
  type AdapterTarget,
} from '@clara/adapter-artifact'
import type { ClaraClient } from '@clara/api-client'
import { HARNESS_PROTOCOL_VERSION } from '@clara/harness-protocol'
import { ADAPTER_KINDS, isAdapterKind, type AdapterKind } from '../adapters/registry.ts'
import { readAdapterRecords } from '../adapters/state.ts'
import { readComposition, desiredAdapters } from '../lifecycle/composition.ts'
import { restartAdapters, startAdapters, stopAdapters } from '../lifecycle/adapters.ts'
import { resolvePaths } from '../paths.ts'
import { createRegistrySet, resolveAdapter } from '../registry/set.ts'
import { collectStatusSnapshot } from '../status/collect.ts'
import { printAdaptersDetail } from '../status/details.ts'
import { adapterLifecycleLabel, adapterLifecycleMessage } from '../status/lifecycle-view.ts'
import { dim, green } from '../ui/color.ts'
import { failure, formatBytes, heading, muted, stateLabel, success, warn } from '../ui/index.ts'
import {
  isHubUnavailableError,
  resolveAdapterActionHub,
  statusReader,
  waitForAdapterTransition,
  type AdapterHubAction,
  type AdapterLifecycleWaitOutcome,
} from './adapter-hub-lifecycle.ts'
import { startSpinner } from '../ui/spinner.ts'
import { renderTable } from '../ui/table.ts'
import { parseAdapterArgs, parseKindSpec } from './adapter-args.ts'
import { adapterListReport } from './adapter-list.ts'
import type { AdapterListEntry } from './adapter-list.ts'
import {
  runAdapterInstall,
  runAdapterRemove,
  runAdapterUpgrade,
  runPairAdapter,
} from './adapter-install.ts'
import { runAdapterControl } from './adapter-control.ts'
import { printLifecycleResult } from './lifecycle-output.ts'

export { adapterListReport }
export type { AdapterListEntry }

export function renderAdaptersHelp(args: readonly string[] = []): string {
  const kind = args.find((arg) => isAdapterKind(arg))
  if (kind) {
    return [
      heading(`Clara ${kind} adapter`),
      '',
      'Usage:',
      `  clara adapters ${kind} start`,
      `  clara adapters ${kind} stop`,
      `  clara adapters ${kind} restart`,
      `  clara adapters ${kind} status [options]`,
      `  clara adapters ${kind} log [options]`,
      `  clara adapters ${kind} verify [--directory <path>] [--write] [--json]`,
      `  clara adapters ${kind} upgrade [--registry <id>] [--no-start] [--allow-downgrade] [--yes] [--json]`,
    ].join('\n')
  }
  return HELP
}

const HELP = `${heading('Clara adapters')}

Usage:
  clara adapters search [--all] [--json]
  clara adapters list [--json]
  clara adapters install <kind>[@version] [--registry <id>] [--pair <code>] [--transport local|relay|docker] [--ws-url <url>] [--from <path>] [--container <name>] [--reuse-pairing] [--no-start]
  clara adapters upgrade [kind] [--registry <id>] [--no-start] [--allow-downgrade] [--yes] [--json]
  clara adapters remove <kind> [--purge]
  clara adapters start|stop|restart
  clara adapters status [--json]
  clara adapters <kind> start|stop|restart|status|log|verify|upgrade [options]
  clara adapters verify <kind> [--directory <path>] [--write] [--json]
  clara adapters pair <kind> [--harness <kind>] [--transport local|relay|docker] [--ws-url <url>] [--install] [--json]
  clara adapters pair --cancel <pairing-id> [--json]

Kinds: ${ADAPTER_KINDS.join(', ')}

Adapter binaries are downloaded from the configured registry sources only when
you ask for one. ${muted('Run `clara adapters search` to see published versions.')}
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
  if (isAdapterKind(sub)) return runAdapterKind(sub, rest)
  if (sub === 'search') return runAdapterSearch(rest)
  if (sub === 'list') return runAdapterList(rest)
  if (sub === 'install') return runAdapterInstall(rest)
  if (sub === 'upgrade') return runAdapterUpgrade(rest)
  if (sub === 'pair') return runPairAdapter(rest)
  if (sub === 'remove') return runAdapterRemove(rest)
  if (sub === 'start' || sub === 'stop' || sub === 'restart') {
    return runAdapterLifecycleCommand(sub, rest)
  }
  if (sub === 'status') {
    const scopedKind = firstValue(rest)
    if (scopedKind !== undefined) {
      if (isAdapterKind(scopedKind) && rest.filter((arg) => !arg.startsWith('-')).length === 1) {
        return runAdapterControl('status', rest)
      }
      throw new Error('usage: clara adapters status [--json]')
    }
    return runAdapterStatus(rest)
  }
  if (sub === 'log') {
    return runAdapterControl('logs', rest)
  }
  if (sub === 'verify') {
    return runAdapterControl('verify', rest)
  }
  throw new Error(`unknown adapters command: ${sub} (try \`clara adapters --help\`)`)
}

async function runAdapterKind(kind: AdapterKind, args: readonly string[]): Promise<number> {
  const [action = '', ...rest] = args
  if (action === '' || action === 'help' || action === '--help' || action === '-h') {
    console.log(HELP)
    return 0
  }
  if (action === 'start' || action === 'stop' || action === 'restart') {
    if (rest.length > 0) {
      throw new Error(`usage: clara adapters ${kind} ${action}`)
    }
    return runAdapterLifecycle(action, [kind])
  }
  if (action === 'status') {
    return runAdapterControl('status', [kind, ...rest])
  }
  if (action === 'log') {
    return runAdapterControl('logs', [kind, ...rest])
  }
  if (action === 'verify') {
    return runAdapterControl('verify', [kind, ...rest])
  }
  if (action === 'upgrade') {
    return runAdapterUpgrade([kind, ...rest])
  }
  throw new Error(`unknown adapter action: ${action} (try \`clara adapters --help\`)`)
}

async function runAdapterLifecycleCommand(
  action: 'start' | 'stop' | 'restart',
  args: readonly string[]
): Promise<number> {
  const parsed = parseAdapterArgs(args)
  if (parsed.options.size > 0 || parsed.flags.size > 0) {
    throw new Error(`usage: clara adapters ${action} [<kind>]`)
  }
  if (parsed.values.length > 1) {
    throw new Error(`usage: clara adapters ${action} [<kind>]`)
  }
  if (parsed.values.length === 1) {
    const spec = parseKindSpec(parsed.values[0]!)
    return runAdapterLifecycle(action, [spec.kind])
  }
  return runAdapterLifecycle(action)
}

async function runAdapterLifecycle(
  action: 'start' | 'stop' | 'restart',
  kinds?: readonly AdapterKind[]
): Promise<number> {
  const env = process.env
  const scoped = kinds !== undefined
  if (action === 'restart') {
    if (scoped && kinds?.length === 1) {
      const hub = resolveAdapterActionHub(env)
      if (hub) return runHubAdapterRestart(hub.client, kinds[0])
    }
    return runLocalAdapterLifecycle(action, kinds)
  }
  // Global stop is maintenance: it preserves desired intent instead of
  // recording an intentional stop in the hub lifecycle.
  const globalStop = action === 'stop' && !scoped
  if (!globalStop) {
    const hub = resolveAdapterActionHub(env)
    if (hub) {
      if (scoped && kinds && kinds.length > 0) {
        return runHubAdapterLifecycle(hub.client, action, kinds)
      }
      if (!scoped && action === 'start') {
        const targets = desiredInstalledAdapters(resolvePaths(), env)
        if (targets.length > 0) return runHubAdapterLifecycle(hub.client, action, targets)
      }
    }
  }
  return runLocalAdapterLifecycle(action, kinds)
}

async function runLocalAdapterLifecycle(
  action: 'start' | 'stop' | 'restart',
  kinds?: readonly AdapterKind[]
): Promise<number> {
  const paths = resolvePaths()
  const spin = startSpinner(`${action} ${kinds?.length === 1 ? kinds[0] : 'adapters'}`)
  const scope = kinds !== undefined ? { kinds } : {}
  try {
    const result =
      action === 'start'
        ? await startAdapters({ paths, ...scope })
        : action === 'stop'
          ? await stopAdapters({ paths, ...scope })
          : await restartAdapters({ paths, ...scope })
    if (result.ok) spin.succeed(`${action} complete.`)
    else spin.fail(`Some adapters did not ${action}.`)
    return printLifecycleResult(result, paths)
  } catch (cause) {
    spin.fail(`${action} failed.`)
    throw cause
  }
}

function desiredInstalledAdapters(
  paths: ReturnType<typeof resolvePaths>,
  env: NodeJS.ProcessEnv
): AdapterKind[] {
  const composition = readComposition(paths, env)
  const records = readAdapterRecords(paths).adapters
  return desiredAdapters(composition).filter((kind) => records[kind] !== undefined)
}

async function runHubAdapterLifecycle(
  client: ClaraClient,
  action: AdapterHubAction,
  kinds: readonly AdapterKind[]
): Promise<number> {
  const spin = startSpinner(`${action} ${kinds.length === 1 ? kinds[0] : 'adapters'}`)
  let ok = true
  for (const kind of kinds) {
    try {
      await client.adapters.action({ kind, action })
    } catch (cause) {
      if (isHubUnavailableError(cause)) {
        spin.stop()
        return runLocalAdapterLifecycle(action, kinds)
      }
      spin.fail(`${action} ${kind} failed.`)
      throw cause
    }
    const outcome = await waitForAdapterTransition(kind, action, statusReader(client))
    if (printHubLifecycleOutcome(kind, action, outcome) !== 0) ok = false
  }
  if (ok) spin.succeed(`${action} complete.`)
  else spin.fail(`Some adapters did not ${action}.`)
  return ok ? 0 : 1
}

async function runHubAdapterRestart(client: ClaraClient, kind: AdapterKind): Promise<number> {
  const spin = startSpinner(`restart ${kind}`)
  for (const step of ['stop', 'start'] as const) {
    try {
      await client.adapters.action({ kind, action: step })
    } catch (cause) {
      if (isHubUnavailableError(cause)) {
        spin.stop()
        return runLocalAdapterLifecycle('restart', [kind])
      }
      spin.fail(`restart ${kind} failed.`)
      throw cause
    }
    const outcome = await waitForAdapterTransition(kind, step, statusReader(client))
    if (outcome.status === 'settled' || outcome.status === 'untracked') {
      if (step === 'start') {
        const code = printHubLifecycleOutcome(kind, 'start', outcome)
        if (code !== 0) {
          spin.fail(`restart ${kind} failed.`)
          return code
        }
      }
      continue
    }
    spin.fail(`restart ${kind} failed.`)
    return printHubLifecycleOutcome(kind, step, outcome)
  }
  spin.succeed('restart complete.')
  return 0
}

function printHubLifecycleOutcome(
  kind: AdapterKind,
  action: AdapterHubAction,
  outcome: AdapterLifecycleWaitOutcome
): number {
  if (outcome.status === 'settled') {
    console.log(success(`${kind} adapter is ${adapterLifecycleLabel(outcome.lifecycle)}.`))
    return 0
  }
  if (outcome.status === 'untracked') {
    console.log(success(`${kind} adapter ${action} accepted.`))
    return 0
  }
  if (outcome.status === 'error') {
    const reason = outcome.lifecycle.reason
    const message = adapterLifecycleMessage(outcome.lifecycle)
    const details: string[] = []
    if (reason !== undefined) details.push(reason)
    if (message !== undefined && message !== reason) details.push(message)
    const detail = details.length > 0 ? ` — ${details.join(': ')}` : ''
    console.error(failure(`${kind} adapter: Error${detail}`))
    return 1
  }
  if (outcome.status === 'timeout') {
    const reason = action === 'start' ? 'start_timeout' : 'stop_timeout'
    const target = action === 'start' ? 'Online' : 'Offline'
    const deadline = outcome.deadlineAt ? `; waiting until ${outcome.deadlineAt}` : ''
    console.error(
      failure(
        `${kind} adapter: Error — ${reason}: timed out waiting for the hub to report ${target}${deadline}`
      )
    )
    return 1
  }
  console.error(
    failure(
      `${kind} adapter: could not read hub status after ${action}: ${errorText(outcome.error)}`
    )
  )
  return 1
}

async function runAdapterStatus(args: readonly string[]): Promise<number> {
  const parsed = parseAdapterArgs(args)
  if (
    parsed.values.length > 0 ||
    parsed.options.size > 0 ||
    [...parsed.flags].some((f) => f !== '--json')
  ) {
    throw new Error('usage: clara adapters status [--json]')
  }
  const snapshot = await collectStatusSnapshot()
  if (parsed.flags.has('--json')) console.log(JSON.stringify(snapshot, null, 2))
  else printAdaptersDetail(snapshot)
  return 0
}

function firstValue(args: readonly string[]): string | undefined {
  return args.find((arg) => !arg.startsWith('-'))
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

/** `clara adapters search` lists the winning candidate for every known kind. */
async function runAdapterSearch(args: readonly string[]): Promise<number> {
  const parsed = parseAdapterArgs(args)
  if (parsed.values.length > 0) throw new Error(`usage: clara adapters search [--all] [--json]`)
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

/** `clara adapters list` shows downloaded adapters and their reported state. */
async function runAdapterList(args: readonly string[]): Promise<number> {
  const parsed = parseAdapterArgs(args)
  if (parsed.values.length > 0) throw new Error(`usage: clara adapters list [--json]`)
  const paths = resolvePaths()
  const entries = adapterListReport(paths)

  if (parsed.flags.has('--json')) {
    console.log(JSON.stringify({ schemaVersion: 1, adapters: entries }, null, 2))
    return 0
  }
  if (entries.length === 0) {
    console.log('No adapters are installed.')
    console.log(muted('Run `clara adapters search` to see published releases.'))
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
        `${entry.kind}: adapter reports harness protocol ${reported}; Clara requires ${HARNESS_PROTOCOL_VERSION}. Run \`clara adapters ${entry.kind} upgrade\` to update it.`
      )
    )
  }
  return 0
}

function runtimeLabel(runtime: AdapterListEntry['state']): string {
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
