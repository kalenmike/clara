import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  deviceLockPath,
  isAlive,
  liveConsumers,
  readConsumers,
  readDeviceLock,
  readManagedRunner,
  removeConsumer,
  removeManagedRunner,
  signal,
  stopIdleDeviceRunner,
  waitForExit,
} from '@clara/runner'
import type { ClaraPaths } from '../paths.ts'
import {
  clearHubManagerPid,
  clearHubRunnerHold,
  ensureHubRunnerControl,
  readHubManagerPid,
  writeHubManagerPid,
  writeHubRunnerControl,
  writeHubRunnerHold,
} from '../runner/hub-control.ts'
import { selfCommand } from '../self.ts'
import { liveServicesState } from '../state/services.ts'
import { engineRunnerReport } from '../state/runner.ts'
import { version } from '../version.ts'
import {
  desiredRunners,
  readComposition,
  RUNNER_NAMES,
  runnerDesired,
  updateComposition,
  withRunnerIntent,
  type RunnerName,
} from './composition.ts'
import {
  lifecycleResult,
  type LifecycleItemResult,
  type LifecycleResourceState,
  type LifecycleResult,
} from './result.ts'

const STOP_WAIT_MS = 5_000
const KILL_WAIT_MS = 1_000

type RunnerOpOutcome = {
  ok: boolean
  already?: boolean
  state?: LifecycleResourceState
  error?: string
}

export type RunnerLifecycleDeps = {
  env?: NodeJS.ProcessEnv
  supervisorRunning?: (paths: ClaraPaths) => boolean
  engineReachable?: () => Promise<boolean>
  spawnManager?: (
    paths: ClaraPaths,
    env: NodeJS.ProcessEnv
  ) => Promise<{ pid?: number; error?: string }>
  performStart?: (paths: ClaraPaths, env: NodeJS.ProcessEnv) => Promise<RunnerOpOutcome>
  performStop?: (paths: ClaraPaths, env: NodeJS.ProcessEnv) => Promise<RunnerOpOutcome>
}

export type RunnerLifecycleOptions = {
  paths: ClaraPaths
  env?: NodeJS.ProcessEnv
  /** Scoped runner names. Omit for the global composition operation. */
  runners?: readonly RunnerName[]
  /** Stop/restart without changing persisted intent (used by top-level stop). */
  preserveIntent?: boolean
  deps?: RunnerLifecycleDeps
}

type Resolved = {
  paths: ClaraPaths
  env: NodeJS.ProcessEnv
  deps: RunnerLifecycleDeps
}

function resolveDeps(options: RunnerLifecycleOptions): Resolved {
  return {
    paths: options.paths,
    env: options.env ?? options.deps?.env ?? process.env,
    deps: options.deps ?? {},
  }
}

function normalizeRunners(runners: readonly RunnerName[]): RunnerName[] {
  const wanted = new Set(runners)
  for (const runner of wanted) {
    if (!(RUNNER_NAMES as readonly string[]).includes(runner)) {
      throw new Error(`unknown runner: ${runner} (expected hub)`)
    }
  }
  return RUNNER_NAMES.filter((runner) => wanted.has(runner))
}

function applyIntent(ctx: Resolved, runners: readonly RunnerName[], desired: boolean): void {
  if (runners.length === 0) return
  updateComposition(
    ctx.paths,
    (current) => runners.reduce((next, runner) => withRunnerIntent(next, runner, desired), current),
    ctx.env
  )
}

function managerAlive(env: NodeJS.ProcessEnv): boolean {
  const pid = readHubManagerPid(env)
  return pid !== undefined && pid !== process.pid && isAlive(pid)
}

function runnerChildAlive(env: NodeJS.ProcessEnv): boolean {
  const managed = readManagedRunner(env)
  return managed !== undefined && isAlive(managed.pid)
}

function hadHubConsumer(env: NodeJS.ProcessEnv): boolean {
  return readConsumers(env).some((consumer) => consumer.kind === 'hub')
}

async function terminatePid(pid: number): Promise<boolean> {
  if (!isAlive(pid)) return true
  signal(pid, 'SIGTERM')
  if (await waitForExit(pid, STOP_WAIT_MS)) return true
  signal(pid, 'SIGKILL')
  return waitForExit(pid, KILL_WAIT_MS)
}

async function stopManager(env: NodeJS.ProcessEnv): Promise<boolean> {
  const pid = readHubManagerPid(env)
  if (pid === undefined) return true
  const alive = pid !== process.pid && isAlive(pid)
  if (alive && !(await terminatePid(pid))) return false
  clearHubManagerPid(env)
  return true
}

async function stopManagedChild(env: NodeJS.ProcessEnv): Promise<boolean> {
  const managed = readManagedRunner(env)
  if (!managed) return true
  const alive = managed.pid !== process.pid && isAlive(managed.pid)
  if (alive && !(await terminatePid(managed.pid))) return false
  removeManagedRunner(env, managed.pid)
  return true
}

function removeConsumers(env: NodeJS.ProcessEnv, mode: 'hub' | 'all'): number {
  let removed = 0
  for (const consumer of readConsumers(env)) {
    if (mode === 'hub' && consumer.kind !== 'hub') continue
    removeConsumer(env, consumer.id)
    removed += 1
  }
  return removed
}

function clearDeadLock(env: NodeJS.ProcessEnv): void {
  const lock = readDeviceLock(env)
  if (lock && isAlive(lock.pid)) return
  try {
    // The device lock is a runtime file; a dead owner must not block restart.
    rmSync(deviceLockPath(env), { force: true })
  } catch {
    // Ignore a lock we could not remove.
  }
}

async function defaultSpawnManager(
  paths: ClaraPaths,
  env: NodeJS.ProcessEnv
): Promise<{ pid?: number; error?: string }> {
  try {
    mkdirSync(paths.logDir, { recursive: true, mode: 0o700 })
    const log = openSync(join(paths.logDir, 'runner-manager.log'), 'a', 0o600)
    try {
      const invocation = selfCommand(['__runner-manager'])
      const child = spawn(invocation.command, invocation.args, {
        detached: true,
        stdio: ['ignore', log, log],
        windowsHide: true,
        env: { ...env, CLARA_VERSION: version() },
      })
      child.unref()
      if (child.pid === undefined) return { error: 'Could not start the runner manager.' }
      writeHubManagerPid(env, child.pid)
      return { pid: child.pid }
    } finally {
      closeSync(log)
    }
  } catch (cause) {
    return { error: cause instanceof Error ? cause.message : String(cause) }
  }
}

async function defaultEngineReachable(): Promise<boolean> {
  return (await engineRunnerReport({ timeoutMs: 1_000 })).reachable
}

function setRunnerControlEnabled(ctx: Resolved, enabled: boolean): void {
  const control = ensureHubRunnerControl(ctx.paths, ctx.env)
  if (control.enabled !== enabled) {
    writeHubRunnerControl(ctx.paths, { ...control, enabled }, ctx.env)
  }
}

function supervisorRunning(ctx: Resolved): boolean {
  return (ctx.deps.supervisorRunning ?? ((paths) => Boolean(liveServicesState(paths.stateFile))))(
    ctx.paths
  )
}

async function defaultStart(ctx: Resolved, scoped: boolean): Promise<RunnerOpOutcome> {
  const supervisor = supervisorRunning(ctx)
  // A live supervisor owns runner convergence and holds the hub consumer until
  // the engine is healthy, so a global start must not gate on engine reachability.
  if (scoped || !supervisor) {
    const reachable = await (ctx.deps.engineReachable ?? defaultEngineReachable)()
    if (!reachable) {
      return { ok: false, state: 'unreachable', error: 'The engine is not reachable.' }
    }
  }
  const alreadyRunning = managerAlive(ctx.env) || runnerChildAlive(ctx.env)
  if (!supervisor && !alreadyRunning) {
    const started = await (ctx.deps.spawnManager ?? defaultSpawnManager)(ctx.paths, ctx.env)
    if (started.error) return { ok: false, error: started.error }
  }
  return { ok: true, already: alreadyRunning }
}

async function defaultStop(ctx: Resolved, preserveIntent: boolean): Promise<RunnerOpOutcome> {
  const had = managerAlive(ctx.env) || runnerChildAlive(ctx.env) || hadHubConsumer(ctx.env)
  if (preserveIntent) {
    removeConsumers(ctx.env, 'all')
    if (!(await stopManager(ctx.env))) {
      return { ok: false, error: 'The runner manager did not stop.', already: !had }
    }
    if (!(await stopManagedChild(ctx.env))) {
      return { ok: false, error: 'The device runner child did not stop.', already: !had }
    }
    clearDeadLock(ctx.env)
    return { ok: true, already: !had, state: 'stopped' }
  }

  removeConsumers(ctx.env, 'hub')
  if (!(await stopManager(ctx.env))) {
    return { ok: false, error: 'The runner manager did not stop.', already: !had }
  }
  if (liveConsumers(ctx.env).length === 0) {
    if (!(await stopManagedChild(ctx.env))) {
      return { ok: false, error: 'The device runner child did not stop.', already: !had }
    }
  } else {
    // Keep the shared child alive for adapter consumers that still want it.
    await stopIdleDeviceRunner(ctx.env).catch(() => undefined)
  }
  clearDeadLock(ctx.env)
  return { ok: true, already: !had, state: 'stopped' }
}

export function clearRunnerHold(paths: ClaraPaths, env: NodeJS.ProcessEnv = process.env): void {
  clearHubRunnerHold(paths, env)
}

export async function startRunners(options: RunnerLifecycleOptions): Promise<LifecycleResult> {
  const ctx = resolveDeps(options)
  const scoped = options.runners !== undefined
  const targets = scoped
    ? normalizeRunners(options.runners ?? [])
    : desiredRunners(readComposition(ctx.paths, ctx.env))
  if (scoped && !options.preserveIntent) applyIntent(ctx, targets, true)
  if (targets.length > 0) {
    setRunnerControlEnabled(ctx, true)
    clearHubRunnerHold(ctx.paths, ctx.env)
  }
  const composition = readComposition(ctx.paths, ctx.env)
  const items: LifecycleItemResult[] = []
  for (const runner of targets) {
    const desired = scoped ? runnerDesired(composition, runner) : true
    const outcome = ctx.deps.performStart
      ? await ctx.deps.performStart(ctx.paths, ctx.env)
      : await defaultStart(ctx, scoped)
    if (!outcome.ok) {
      items.push({
        kind: 'runner',
        name: runner,
        state: outcome.state ?? 'failed',
        desired,
        already: outcome.already === true,
        ...(outcome.error ? { error: outcome.error } : {}),
      })
      continue
    }
    items.push({
      kind: 'runner',
      name: runner,
      state: 'running',
      desired,
      already: outcome.already === true,
    })
  }
  return lifecycleResult('start', 'runners', items)
}

export async function stopRunners(options: RunnerLifecycleOptions): Promise<LifecycleResult> {
  const ctx = resolveDeps(options)
  const scoped = options.runners !== undefined
  const preserve = options.preserveIntent ?? !scoped
  const targets = scoped ? normalizeRunners(options.runners ?? []) : [...RUNNER_NAMES]
  if (!preserve) applyIntent(ctx, targets, false)
  if (targets.length > 0) {
    if (preserve) writeHubRunnerHold(ctx.paths, ctx.env)
    else setRunnerControlEnabled(ctx, false)
  }
  const composition = readComposition(ctx.paths, ctx.env)
  const items: LifecycleItemResult[] = []
  for (const runner of targets) {
    const outcome = ctx.deps.performStop
      ? await ctx.deps.performStop(ctx.paths, ctx.env)
      : await defaultStop(ctx, preserve)
    const desired = runnerDesired(composition, runner)
    if (!outcome.ok) {
      items.push({
        kind: 'runner',
        name: runner,
        state: outcome.state ?? 'failed',
        desired,
        already: outcome.already === true,
        ...(outcome.error ? { error: outcome.error } : {}),
      })
      continue
    }
    items.push({
      kind: 'runner',
      name: runner,
      state: 'stopped',
      desired,
      already: outcome.already === true,
    })
  }
  const survivors = items.filter((item) => item.state === 'failed').map((item) => item.name)
  return lifecycleResult('stop', 'runners', items, { survivors })
}

export async function restartRunners(options: RunnerLifecycleOptions): Promise<LifecycleResult> {
  const ctx = resolveDeps(options)
  const scoped = options.runners !== undefined
  const targets = scoped
    ? normalizeRunners(options.runners ?? [])
    : desiredRunners(readComposition(ctx.paths, ctx.env))
  if (scoped && !options.preserveIntent) applyIntent(ctx, targets, true)
  if (targets.length > 0) {
    setRunnerControlEnabled(ctx, true)
    writeHubRunnerHold(ctx.paths, ctx.env)
  }
  const composition = readComposition(ctx.paths, ctx.env)
  const items: LifecycleItemResult[] = []
  const survivors: string[] = []
  for (const runner of targets) {
    const desired = runnerDesired(composition, runner) || scoped
    const stopped = ctx.deps.performStop
      ? await ctx.deps.performStop(ctx.paths, ctx.env)
      : await defaultStop(ctx, true)
    if (!stopped.ok) {
      items.push({
        kind: 'runner',
        name: runner,
        state: stopped.state ?? 'failed',
        desired,
        already: false,
        ...(stopped.error ? { error: stopped.error } : {}),
      })
      survivors.push(runner)
      continue
    }
    clearHubRunnerHold(ctx.paths, ctx.env)
    const started = ctx.deps.performStart
      ? await ctx.deps.performStart(ctx.paths, ctx.env)
      : await defaultStart(ctx, scoped)
    if (!started.ok) {
      items.push({
        kind: 'runner',
        name: runner,
        state: started.state ?? 'failed',
        desired,
        already: false,
        ...(started.error ? { error: started.error } : {}),
      })
      continue
    }
    items.push({
      kind: 'runner',
      name: runner,
      state: 'running',
      desired,
      already: false,
    })
  }
  return lifecycleResult('restart', 'runners', items, { survivors })
}
