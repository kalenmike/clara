import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  deviceLogPath,
  isAlive,
  liveConsumers,
  mergeRunnerDesired,
  readDeviceLock,
  readDisabled,
  readManagedRunner,
  signal,
  stopIdleDeviceRunner,
  waitForExit,
  writeDisabled,
  type RunnerSnapshot,
  type RunnerWorkspace,
} from '@clara/runner'
import { resolvePaths, type ClaraPaths } from '../paths.ts'
import { HubRunnerController } from '../runner/hub-consumer.ts'
import {
  clearHubManagerPid,
  ensureHubRunnerControl,
  hubRunnerWorkspace,
  readHubManagerPid,
  readHubRunnerControl,
  writeHubManagerPid,
  writeHubRunnerControl,
  type HubRunnerControl,
} from '../runner/hub-control.ts'
import { setRunnerIntent } from '../lifecycle/composition.ts'
import { liveState } from '../service/lifecycle.ts'
import { waitFor } from '../service/probe.ts'
import { selfCommand } from '../self.ts'
import { detectRole } from '../state/role.ts'
import { engineRunnerReport, followRunnerLog } from '../state/runner.ts'
import { dim, green, red, yellow } from '../ui/color.ts'
import { formatDuration, success, warn } from '../ui/index.ts'
import { version } from '../version.ts'
import { runnerStartGuard } from './role-guard.ts'

const READY_TIMEOUT_MS = 10_000
const MANAGER_STOP_MS = 5_000
const MANAGER_KILL_MS = 1_000
const HUB_RELEASE_MS = 10_000

type StartOptions = {
  workspace?: string
  foreground: boolean
}

type LogOptions = {
  lines: number
  follow: boolean
}

/** `clara runner <start|stop|status|logs>` */
export async function runRunnerCommand(args: readonly string[]): Promise<number> {
  const [sub = '', ...rest] = args
  if (sub === 'start') return runRunnerStart(rest)
  if (sub === 'stop') return runRunnerStop(rest)
  if (sub === 'status') return runRunnerStatus(rest)
  if (sub === 'logs') return runRunnerLogs(rest)
  if (sub === '' || sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(
      [
        'Manage the hub device script runner',
        '',
        'The hub device consumer serves the engine workspace and any explicit',
        'workspaces. A running supervisor owns the consumer; otherwise start',
        'launches a detached manager.',
        '',
        'Usage:',
        '  clara runner start [--workspace <path>] [--foreground]',
        '  clara runner stop [--workspace <path>]',
        '  clara runner status [--workspace <path>] [--json]',
        '  clara runner logs [--tail <n>] [--no-follow]',
      ].join('\n')
    )
    return 0
  }
  throw new Error(`unknown runner command: ${sub} (try \`clara runner --help\`)`)
}

/** `clara runner start [--workspace <path>] [--foreground]` */
export async function runRunnerStart(args: readonly string[]): Promise<number> {
  const options = parseStart(args)
  const env = process.env
  const paths = resolvePaths(env)
  const guard = runnerStartGuard(detectRole(paths))
  if (guard) {
    console.error(guard)
    return 1
  }
  setRunnerIntent(paths, 'hub', true, env)

  const engine = await engineRunnerReport()
  if (!engine.reachable) {
    console.error(
      `The engine is not reachable at ${engine.url}. Start it with \`clara start engine\`.`
    )
    return 1
  }

  const target = resolve(options.workspace ?? hubRunnerWorkspace(env))
  if (options.workspace) addRunnerWorkspace(paths, options.workspace, env)
  else enableHubRunner(paths, env)

  if (options.foreground) {
    const controller = new HubRunnerController({
      paths,
      env,
      role: 'daemon',
      keepAlive: true,
      health: probeEngine,
    })
    await controller.start()
    await waitForStopSignal()
    await controller.stop()
    return 0
  }

  const supervisor = liveState(paths)
  const managerPid = readHubManagerPid(env)
  if (supervisor) {
    console.log(
      `The running supervisor (pid ${supervisor.supervisor.pid}) will converge to the new runner control.`
    )
  } else if (managerPid !== undefined && isAlive(managerPid)) {
    console.log(
      `The detached runner manager (pid ${managerPid}) will converge to the new runner control.`
    )
  } else {
    spawnRunnerManager(paths, env)
  }

  if (await waitForLiveRunner(target)) {
    console.log(success(`The hub runner is serving ${target}.`))
  } else {
    console.log(warn(`The hub runner is starting; ${target} is not registered yet.`))
  }
  console.log(dim(`Logs: ${deviceLogPath(env)}`))
  return 0
}

/** `clara runner stop [--workspace <path>]` */
async function runRunnerStop(args: readonly string[]): Promise<number> {
  const env = process.env
  const paths = resolvePaths(env)
  const workspace = parseWorkspace(args, 'usage: clara runner stop [--workspace <path>]')

  if (workspace) {
    const path = disableRunnerWorkspace(paths, workspace, env)
    console.log(
      `Stopped serving ${path}. It stays stopped until \`clara runner start --workspace ${path}\`.`
    )
    return 0
  }

  const before = readManagedRunner(env)
  setRunnerIntent(paths, 'hub', false, env)
  writeHubRunnerControl(paths, { ...readHubRunnerControl(paths, env), enabled: false }, env)
  console.log(success('Disabled the hub runner consumer.'))

  const managerPid = readHubManagerPid(env)
  if (managerPid !== undefined) {
    if (isAlive(managerPid)) {
      signal(managerPid, 'SIGTERM')
      if (!(await waitForExit(managerPid, MANAGER_STOP_MS)) && isAlive(managerPid)) {
        signal(managerPid, 'SIGKILL')
        await waitForExit(managerPid, MANAGER_KILL_MS)
      }
    }
    clearHubManagerPid(env)
  }

  // A supervisor releases its hub consumer on the next reconcile tick. Once no
  // hub consumer remains, stop the child if no adapter still wants it.
  await waitFor(
    () => liveConsumers(env).every((consumer) => consumer.kind !== 'hub'),
    HUB_RELEASE_MS,
    500
  )
  const stoppedPid = await stopIdleDeviceRunner(env)
  const remaining = readManagedRunner(env)
  if (remaining && isAlive(remaining.pid)) {
    console.log(`The device runner remains for other consumers (pid ${remaining.pid}).`)
  } else if (stoppedPid !== undefined) {
    console.log(success(`Stopped the device runner (pid ${stoppedPid}).`))
  } else if (before && !isAlive(before.pid)) {
    console.log(success(`Stopped the device runner (pid ${before.pid}).`))
  } else {
    console.log('The device runner is not running.')
  }
  return 0
}

/** `clara runner status [--workspace <path>] [--json]` */
export async function runRunnerStatus(args: readonly string[]): Promise<number> {
  const { workspace, json } = parseStatus(args)
  const env = process.env
  const paths = resolvePaths(env)
  const engine = await engineRunnerReport(workspace ? { workspace } : {})
  const control = readHubRunnerControl(paths, env)
  const base = resolve(hubRunnerWorkspace(env))
  const wanted = control.workspaces.map((entry) => ({ ...entry, path: resolve(entry.path) }))
  const supervisorPid = liveState(paths)?.supervisor.pid ?? null
  const managerPid = visibleManagerPid(env)
  const managed = readManagedRunner(env)
  const lock = readDeviceLock(env)
  const consumers = liveConsumers(env)
  const disabled = readDisabled(env)
  const desired = mergeRunnerDesired(consumers, disabled)
  const log = deviceLogPath(env)

  if (json) {
    console.log(
      JSON.stringify(
        {
          engine: {
            url: engine.url,
            reachable: engine.reachable,
            error: engine.error ?? null,
          },
          ...(workspace ? { workspace } : {}),
          hub: {
            enabled: control.enabled,
            base,
            wanted,
          },
          managers: {
            supervisorPid,
            managerPid,
          },
          device: {
            managed: managed ?? null,
            lock: lock ?? null,
            consumers,
            desired,
            disabled,
            log,
          },
          runners: engine.runners,
        },
        null,
        2
      )
    )
    return 0
  }

  const engineLabel = engine.reachable ? engine.url : `${engine.url} ${red('(unreachable)')}`
  console.log(`engine:    ${engineLabel}`)
  if (!engine.reachable && engine.error) console.log(dim(`           ${engine.error}`))
  if (workspace) console.log(`workspace: ${workspace}`)
  printRunners(engine.runners)
  console.log(`hub:       ${control.enabled ? green('enabled') : dim('stopped')}`)
  console.log(`base:      ${base}`)
  console.log(`wanted:    ${listPaths(wanted.map((entry) => entry.path))}`)
  console.log(`disabled:  ${listPaths(disabled)}`)
  const managers = [
    supervisorPid !== null ? `supervisor pid ${supervisorPid}` : '',
    managerPid !== null ? `detached pid ${managerPid}` : '',
  ].filter((line) => !!line)
  console.log(`manager:   ${managers.length > 0 ? managers.join(' | ') : dim('none')}`)
  console.log(
    `device:    ${
      managed && isAlive(managed.pid) ? green(`running pid ${managed.pid}`) : dim('none')
    }`
  )
  if (consumers.length === 0) {
    console.log(`consumers: ${dim('none')}`)
  } else {
    console.log('consumers:')
    for (const consumer of consumers) {
      const kind = consumer.kind === 'adapter' ? `adapter:${consumer.name ?? 'unknown'}` : 'hub'
      const age = formatDuration(Math.max(0, Date.now() - consumer.updatedAt))
      console.log(`  ${consumer.id}  ${kind}  pid ${consumer.pid}  ${age}`)
    }
  }
  console.log(`desired:   ${listPaths(desired.map((entry) => entry.path))}`)
  console.log(
    `lock:      ${
      lock
        ? `${lock.owner} pid ${lock.pid}${lock.childPid !== undefined ? ` child ${lock.childPid}` : ''}`
        : dim('none')
    }`
  )
  console.log(`log:       ${log}`)
  return 0
}

/** `clara runner logs [--tail <n>] [--no-follow]` */
export async function runRunnerLogs(args: readonly string[]): Promise<number> {
  const options = parseLogs(args)
  return followRunnerLog({
    path: deviceLogPath(process.env),
    lines: options.lines,
    follow: options.follow,
  })
}

/**
 * Enable the hub consumer and add one explicit workspace. Adding a workspace
 * also clears it from the device-disabled list so start is the inverse of stop.
 */
export function addRunnerWorkspace(
  paths: ClaraPaths,
  workspace: string,
  env: NodeJS.ProcessEnv = process.env
): HubRunnerControl {
  const path = resolve(workspace)
  const control = ensureHubRunnerControl(paths, env)
  const existing = control.workspaces.find((entry) => resolve(entry.path) === path)
  const entry: RunnerWorkspace = { ...(existing ?? {}), path }
  const next: HubRunnerControl = {
    enabled: true,
    workspaces: [...control.workspaces.filter((item) => resolve(item.path) !== path), entry],
  }
  writeHubRunnerControl(paths, next, env)
  writeDisabled(
    env,
    readDisabled(env).filter((item) => resolve(item) !== path)
  )
  return next
}

/**
 * Disable one explicit workspace without changing the hub consumer. It stays
 * disabled until `clara runner start --workspace` clears the device list.
 */
export function disableRunnerWorkspace(
  paths: ClaraPaths,
  workspace: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const path = resolve(workspace)
  const control = readHubRunnerControl(paths, env)
  writeHubRunnerControl(
    paths,
    {
      ...control,
      workspaces: control.workspaces.filter((item) => resolve(item.path) !== path),
    },
    env
  )
  writeDisabled(env, [...readDisabled(env), path])
  return path
}

function enableHubRunner(
  paths: ClaraPaths,
  env: NodeJS.ProcessEnv = process.env
): HubRunnerControl {
  const control = ensureHubRunnerControl(paths, env)
  const next: HubRunnerControl = { ...control, enabled: true }
  writeHubRunnerControl(paths, next, env)
  return next
}

function spawnRunnerManager(paths: ClaraPaths, env: NodeJS.ProcessEnv): void {
  mkdirSync(paths.logDir, { recursive: true, mode: 0o700 })
  const logPath = join(paths.logDir, 'runner-manager.log')
  const log = openSync(logPath, 'a', 0o600)
  try {
    const invocation = selfCommand(['__runner-manager'])
    const child = spawn(invocation.command, invocation.args, {
      detached: true,
      stdio: ['ignore', log, log],
      windowsHide: true,
      env: { ...env, CLARA_VERSION: version() },
    })
    child.unref()
    if (child.pid === undefined) throw new Error('Could not start the runner manager.')
    writeHubManagerPid(env, child.pid)
    console.log(success(`Started the runner manager (pid ${child.pid}).`))
  } finally {
    closeSync(log)
  }
}

async function probeEngine(): Promise<boolean> {
  return (await engineRunnerReport()).reachable
}

/** Wait for the engine to report a live runner row for this workspace. */
async function waitForLiveRunner(workspace: string): Promise<boolean> {
  const target = resolve(workspace)
  return waitFor(
    async () => {
      const report = await engineRunnerReport({ workspace: target })
      return report.runners.some((runner) => runner.live && resolve(runner.workspace) === target)
    },
    READY_TIMEOUT_MS,
    500
  )
}

function visibleManagerPid(env: NodeJS.ProcessEnv): number | null {
  const pid = readHubManagerPid(env)
  return pid !== undefined && isAlive(pid) ? pid : null
}

function printRunners(runners: readonly RunnerSnapshot[]): void {
  if (runners.length === 0) {
    console.log(`runners:   ${dim('none registered')}`)
    return
  }
  console.log('runners:')
  const groups = new Map<string, RunnerSnapshot[]>()
  for (const runner of runners) {
    const list = groups.get(runner.runnerId) ?? []
    list.push(runner)
    groups.set(runner.runnerId, list)
  }
  for (const [runnerId, group] of groups) {
    const first = group[0]
    if (!first) continue
    const live = group.some((runner) => runner.live)
    const age = Math.max(...group.map((runner) => runner.ageMs))
    const state = live
      ? green(`live  ${formatDuration(age)}`)
      : yellow(`stale ${formatDuration(age)}`)
    const platform = first.platform ? `  ${first.platform}` : ''
    const machine = first.machine ? ` @${first.machine}` : ''
    const version = first.version ? `  ${first.version}` : ''
    const workspace = group.length === 1 ? first.workspace : `${group.length} workspaces`
    console.log(`  ${state}  ${workspace}${platform}${machine}${version}  ${dim(runnerId)}`)
    if (group.length > 1) {
      for (const runner of group) {
        console.log(dim(`      ${runner.workspace}${runner.live ? '' : ' (stale)'}`))
      }
    }
  }
}

function listPaths(paths: readonly string[]): string {
  return paths.length > 0 ? paths.join(', ') : dim('none')
}

function waitForStopSignal(): Promise<void> {
  return new Promise((resolveSignal) => {
    const stop = (): void => {
      process.removeListener('SIGINT', stop)
      process.removeListener('SIGTERM', stop)
      resolveSignal()
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  })
}

function parseStart(args: readonly string[]): StartOptions {
  let workspace: string | undefined
  let foreground = false
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--foreground') {
      foreground = true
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
    throw new Error(`unknown option: ${arg}`)
  }
  return { ...(workspace ? { workspace } : {}), foreground }
}

function parseWorkspace(args: readonly string[], usage: string): string | undefined {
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
    throw new Error(usage)
  }
  return workspace
}

function parseStatus(args: readonly string[]): { workspace?: string; json: boolean } {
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
    throw new Error('usage: clara runner status [--workspace <path>] [--json]')
  }
  return { ...(workspace ? { workspace } : {}), json }
}

function parseLogs(args: readonly string[]): LogOptions {
  let lines = 80
  let follow = true
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--no-follow') {
      follow = false
      continue
    }
    if (arg === '--tail' || arg === '--lines') {
      const value = args[++index]
      if (!value) throw new Error(`${arg} needs a number`)
      lines = positive(value)
      continue
    }
    if (arg.startsWith('--tail=') || arg.startsWith('--lines=')) {
      lines = positive(arg.slice(arg.indexOf('=') + 1))
      continue
    }
    throw new Error(`unknown option: ${arg}`)
  }
  return { lines, follow }
}

function positive(value: string): number {
  const parsed = Number.parseInt(value, 10)
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`invalid line count: ${value}`)
  return parsed
}
