import { resolve } from 'node:path'
import {
  RunnerClient,
  deviceLogPath,
  engineToken,
  engineURL,
  isAlive,
  liveConsumers,
  mergeRunnerDesired,
  readConsumers,
  readDeviceLock,
  readDisabled,
  readManagedRunner,
  removeConsumer,
  runMultiRunnerCommand,
  runnerSnapshots,
  stopIdleDeviceRunner,
  writeDisabled,
  type DeviceLock,
  type RunnerConsumer,
  type RunnerSnapshot,
} from '@clara/runner'
import {
  ensureRunnerControl,
  writeRunnerControl,
  type AdapterRunnerControl,
  type RunnerDesired,
} from './runner-legacy.ts'
import type { AdapterVerifyCheck } from './cli.ts'
import type { AdapterPaths } from './types.ts'

/**
 * `clara-adapter-<kind> runner <status|start|stop>` edits this adapter's runner
 * consumer control. The daemon publishes the control as a device consumer; the
 * shared device manager merges every consumer on the machine and owns the one
 * runner child.
 */
export async function runnerCommand(
  options: { name: string; paths: AdapterPaths },
  args: string[]
): Promise<void> {
  const [sub = 'status', ...rest] = args
  if (sub === 'status') {
    await printRunnerStatus(options, rest)
    return
  }
  if (sub === 'start') {
    await requestRunner(options, rest)
    return
  }
  if (sub === 'stop') {
    await releaseRunner(options, rest)
    return
  }
  if (sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(runnerHelp(options.name))
    return
  }
  throw new Error(
    `unknown runner command: ${sub} (try \`clara-adapter-${options.name} runner help\`)`
  )
}

function runnerHelp(name: string): string {
  return `Script runner for the ${name} adapter

Usage:
  clara-adapter-${name} runner status [--workspace <path>] [--json]
  clara-adapter-${name} runner start [--workspace <path>] [--concurrency <n>] [--label <label>]
  clara-adapter-${name} runner stop [--workspace <path>]

The adapter daemon publishes this adapter's workspace requests to the shared
device runner. By default it follows live harness registrations; start/stop
without a workspace toggles that automatic behavior, and stop --workspace makes
a workspace stay stopped. Status combines the engine registrations with the
device runner's child, consumers, lock, and disabled paths.`
}

type StatusReport = {
  engine: { url: string; reachable: boolean; error: string | null }
  workspace?: string
  control: AdapterRunnerControl
  runners: RunnerSnapshot[]
  managed: { pid: number; running: boolean; workspaces: string[] } | null
  lock: DeviceLock | null
  consumers: RunnerConsumer[]
  disabled: string[]
  log: string
}

async function collectRunnerStatus(options: {
  paths: AdapterPaths
  workspace?: string
}): Promise<StatusReport> {
  const url = engineURL()
  const token = engineToken()
  let reachable = false
  let error: string | null = null
  let runners: RunnerSnapshot[] = []
  if (!token) {
    error = 'no engine endpoint published; start the adapter daemon first'
  } else {
    try {
      const client = new RunnerClient({ url, token, timeoutMs: 2_000 })
      const rows = await client.adapters(options.workspace)
      runners = runnerSnapshots(rows)
      reachable = true
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    }
  }
  const managed = readManagedRunner()
  return {
    engine: { url, reachable, error },
    ...(options.workspace ? { workspace: options.workspace } : {}),
    control: ensureRunnerControl(options.paths),
    runners,
    managed: managed
      ? { pid: managed.pid, running: isAlive(managed.pid), workspaces: managed.workspaces }
      : null,
    lock: readDeviceLock() ?? null,
    consumers: liveConsumers(),
    disabled: readDisabled(),
    log: deviceLogPath(),
  }
}

function groupRunners(runners: readonly RunnerSnapshot[]): Map<string, RunnerSnapshot[]> {
  const groups = new Map<string, RunnerSnapshot[]>()
  for (const runner of runners) {
    const list = groups.get(runner.runnerId) ?? []
    list.push(runner)
    groups.set(runner.runnerId, list)
  }
  return groups
}

async function printRunnerStatus(options: { paths: AdapterPaths }, args: string[]): Promise<void> {
  const { workspace, json } = parseStatusArgs(args)
  const report = await collectRunnerStatus({
    paths: options.paths,
    ...(workspace ? { workspace } : {}),
  })
  if (json) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  console.log(`engine:   ${report.engine.url}${report.engine.reachable ? '' : ' (unreachable)'}`)
  if (report.engine.error) console.log(`          ${report.engine.error}`)
  if (workspace) console.log(`workspace: ${workspace}`)

  const groups = groupRunners(report.runners)
  if (groups.size === 0) {
    console.log('runner:   none registered')
  } else {
    for (const [runnerId, runners] of groups) {
      const live = runners.filter((runner) => runner.live).length
      const oldest = Math.max(...runners.map((runner) => runner.ageMs))
      console.log(`runner:   ${runnerId}  ${live}/${runners.length} live  ${formatAge(oldest)}`)
      for (const runner of runners) {
        const state = runner.live
          ? `live  ${formatAge(runner.ageMs)}`
          : `stale ${formatAge(runner.ageMs)}`
        console.log(`  ${state}  ${runner.workspace}`)
      }
    }
  }

  console.log(`auto:     ${report.control.auto ? 'on' : 'off'}`)
  for (const entry of report.control.workspaces) console.log(`wanted:   ${entry.path}`)
  for (const path of report.disabled) console.log(`disabled: ${path}`)
  if (report.control.workspaces.length === 0 && report.disabled.length === 0) {
    console.log('state:    following live harness registrations only')
  }
  for (const entry of mergeRunnerDesired(report.consumers, report.disabled)) {
    console.log(`desired:  ${entry.path}`)
  }
  console.log(
    `managed:  ${
      report.managed
        ? `${report.managed.running ? 'running' : 'exited'} (pid ${report.managed.pid})`
        : 'no runner child'
    }`
  )
  if (report.managed) {
    for (const path of report.managed.workspaces) console.log(`  ${path}`)
  }
  if (report.consumers.length === 0) {
    console.log('consumer: none registered')
  } else {
    for (const consumer of report.consumers) {
      const label = consumer.kind === 'adapter' ? `adapter ${consumer.name ?? ''}` : consumer.kind
      console.log(
        `consumer: ${consumer.id}  ${label.trim()}  pid ${consumer.pid}  ${formatAge(
          Date.now() - consumer.updatedAt
        )}`
      )
      for (const workspace of consumer.workspaces) console.log(`  ${workspace.path}`)
    }
  }
  if (report.lock) {
    console.log(`lock:     ${report.lock.adapter || 'device'} pid ${report.lock.pid}`)
  }
  console.log(`log:      ${report.log}`)
}

/**
 * `runner start` enables automatic discovery or records one workspace. The
 * daemon publishes the change as a consumer on its next refresh; this command
 * never spawns a runner child.
 */
async function requestRunner(
  options: { name: string; paths: AdapterPaths },
  args: string[]
): Promise<void> {
  const { workspace, concurrency, labels } = parseStartArgs(args)
  if (!engineToken()) {
    throw new Error(
      `No engine endpoint is published. Start the adapter daemon with \`clara-adapter-${options.name} start\`.`
    )
  }
  const control = ensureRunnerControl(options.paths)
  if (!workspace) {
    writeRunnerControl(options.paths, { ...control, auto: true })
    console.log('The adapter daemon now follows live harness registrations for the device runner.')
    console.log(`Logs: ${deviceLogPath()}`)
    return
  }

  const target = resolve(workspace)
  const entry: RunnerDesired = {
    path: target,
    ...(concurrency !== undefined ? { concurrency } : {}),
    ...(labels.length ? { labels } : {}),
  }
  const desired = control.workspaces.filter((existing) => resolve(existing.path) !== target)
  desired.push(entry)
  writeRunnerControl(options.paths, { ...control, workspaces: desired })

  const disabled = readDisabled().filter((path) => resolve(path) !== target)
  writeDisabled(process.env, disabled)
  console.log(`The device runner will serve ${target} after the daemon reconciles.`)
  console.log(`Logs: ${deviceLogPath()}`)
}

/**
 * `runner stop --workspace` makes a workspace stay stopped. Without a workspace
 * it turns off automatic discovery, drops this adapter's consumers, and stops
 * the child only when no other consumer still wants it.
 */
async function releaseRunner(
  options: { name: string; paths: AdapterPaths },
  args: string[]
): Promise<void> {
  const { workspace } = parseStopArgs(args)
  const control = ensureRunnerControl(options.paths)
  const env = process.env
  if (!workspace) {
    writeRunnerControl(options.paths, { ...control, auto: false, workspaces: [] })
    for (const consumer of readConsumers(env)) {
      if (consumer.kind === 'adapter' && consumer.name === options.name) {
        removeConsumer(env, consumer.id)
      }
    }
    const stopped = await stopIdleDeviceRunner(env)
    console.log(
      stopped !== undefined
        ? `Stopped the device runner (pid ${stopped}).`
        : 'No device runner child stopped; another consumer may still need it.'
    )
    return
  }

  const target = resolve(workspace)
  writeRunnerControl(options.paths, {
    ...control,
    workspaces: control.workspaces.filter((entry) => resolve(entry.path) !== target),
  })
  const disabled = readDisabled(env).filter((path) => resolve(path) !== target)
  disabled.push(target)
  writeDisabled(env, disabled)
  console.log(`${target} stays stopped until \`runner start --workspace ${target}\`.`)
}

/**
 * Hidden `__runner` command: the device-managed runner child. It re-resolves
 * the engine endpoint per request so a daemon restart (new gateway port and
 * token) does not kill it.
 *
 * With `--workspaces-file` one process serves every workspace in that file;
 * the device manager rewrites the file as consumers appear and disappear.
 */
export async function serveRunnerProcess(name: string, args: string[]): Promise<void> {
  await runMultiRunnerCommand(args, { name })
}

function parseStatusArgs(args: string[]): { workspace?: string; json: boolean } {
  let workspace: string | undefined
  let json = false
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--json') {
      json = true
      continue
    }
    if (arg === '--workspace') {
      workspace = args[++index]
      if (!workspace) throw new Error('--workspace needs a path')
      continue
    }
    if (arg.startsWith('--workspace=')) {
      workspace = arg.slice('--workspace='.length)
      if (!workspace) throw new Error('--workspace needs a path')
      continue
    }
    throw new Error('usage: runner status [--workspace <path>] [--json]')
  }
  return { ...(workspace ? { workspace } : {}), json }
}

function parseStartArgs(args: string[]): {
  workspace?: string
  concurrency?: number
  labels: string[]
} {
  let workspace: string | undefined
  let concurrency: number | undefined
  const labels: string[] = []
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--workspace') {
      workspace = args[++index]
      if (!workspace) throw new Error('--workspace needs a path')
      continue
    }
    if (arg.startsWith('--workspace=')) {
      workspace = arg.slice('--workspace='.length)
      if (!workspace) throw new Error('--workspace needs a path')
      continue
    }
    if (arg === '--concurrency') {
      const value = Number.parseInt(args[++index] ?? '', 10)
      if (!Number.isInteger(value) || value <= 0) throw new Error('--concurrency needs a number')
      concurrency = value
      continue
    }
    if (arg === '--label') {
      const label = args[++index]
      if (!label) throw new Error('--label needs a value')
      labels.push(label)
      continue
    }
    throw new Error(
      'usage: runner start [--workspace <path>] [--concurrency <n>] [--label <label>]'
    )
  }
  return { ...(workspace ? { workspace } : {}), ...(concurrency ? { concurrency } : {}), labels }
}

function parseStopArgs(args: string[]): { workspace?: string } {
  let workspace: string | undefined
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--workspace') {
      workspace = args[++index]
      if (!workspace) throw new Error('--workspace needs a path')
      continue
    }
    if (arg.startsWith('--workspace=')) {
      workspace = arg.slice('--workspace='.length)
      if (!workspace) throw new Error('--workspace needs a path')
      continue
    }
    throw new Error('usage: runner stop [--workspace <path>]')
  }
  return { ...(workspace ? { workspace } : {}) }
}

/**
 * Verify check: the workspace being verified must have a live runner
 * registration on the engine, otherwise script steps cannot run there.
 */
export async function verifyRunnerCheck(options: {
  paths: AdapterPaths
  directory?: string
}): Promise<AdapterVerifyCheck> {
  const directory = resolve(options.directory ?? process.cwd())
  const url = engineURL()
  const token = engineToken()
  if (!token) {
    return {
      name: 'runner',
      status: 'skip',
      detail: 'no engine endpoint published; start the adapter daemon first',
    }
  }
  let runners: RunnerSnapshot[]
  try {
    const client = new RunnerClient({ url, token, timeoutMs: 2_000 })
    runners = runnerSnapshots(await client.adapters())
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    return { name: 'runner', status: 'fail', detail: `engine unreachable at ${url}: ${message}` }
  }
  const live = runners.filter((runner) => runner.live)
  const here = live.filter((runner) => runner.workspace === directory)
  if (here.length > 0) {
    return {
      name: 'runner',
      status: 'ok',
      detail: `${here[0].id} live for ${directory}`,
      data: { runners: here.map((runner) => ({ id: runner.id, workspace: runner.workspace })) },
    }
  }
  const elsewhere = live.map((runner) => runner.workspace)
  const detail = elsewhere.length
    ? `no live runner for ${directory}; live runners serve ${elsewhere.join(', ')}`
    : `no runner registered with the engine at ${url}`
  return {
    name: 'runner',
    status: 'fail',
    detail,
    ...(elsewhere.length ? { data: { live: elsewhere } } : {}),
  }
}

function formatAge(ms: number): string {
  if (!Number.isFinite(ms)) return 'never'
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ${minutes % 60}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}
