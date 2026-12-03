import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { hostname } from 'node:os'
import { join, resolve } from 'node:path'
import { RUNNER_STALE_MS, RunnerClient, claraDataDir, engineToken, engineURL } from '@clara/runner'
import { selfCommand, selfEntry } from './service.ts'
import type { AdapterPaths } from './types.ts'

const RECONCILE_MS = 10_000
const BACKOFF_BASE_MS = 5_000
const BACKOFF_MAX_MS = 5 * 60_000
const STOP_WAIT_MS = 5_000

/** One workspace this machine's runner should serve. */
export type RunnerDesired = {
  path: string
  concurrency?: number
  labels?: string[]
}

/** Shared, sticky control state written by `runner start|stop`. */
export type RunnerControlState = {
  /** Follow live harness registrations on this machine. */
  auto: boolean
  /** Workspaces requested explicitly with `runner start --workspace`. */
  workspaces: RunnerDesired[]
  /** Workspaces the operator stopped; they stay stopped across reconciles. */
  disabled: string[]
}

/** The one supervised runner child recorded for this machine. */
export type ManagedRunner = {
  pid: number
  workspaces: string[]
  startedAt: number
}

export type RunnerLock = {
  pid: number
  owner: string
  adapter: string
  childPid?: number
  startedAt: number
}

/** A legacy per-workspace runner child, kept for upgrade cleanup. */
export type RunnerChild = {
  hash: string
  pid: number
  workspace: string
}

function managedDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(claraDataDir(env), 'runner-managed')
}

export function runnerControlPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(managedDir(env), 'state.json')
}

export function runnerWorkspacesPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(managedDir(env), 'workspaces.json')
}

export function runnerManagedPidPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(managedDir(env), 'runner.pid')
}

export function runnerLockPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(managedDir(env), 'machine.lock')
}

export function runnerManagedLogPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(managedDir(env), 'runner.log')
}

export function runnerDesiredPath(paths: AdapterPaths): string {
  return join(paths.dataDir, 'runner.json')
}

export function runnerLogPath(paths: AdapterPaths): string {
  return join(paths.dataDir, 'runner.log')
}

export function runnerWorkspaceHash(workspace: string): string {
  return createHash('sha256').update(workspace).digest('hex').slice(0, 12)
}

function childPidPath(paths: AdapterPaths, hash: string): string {
  return join(paths.dataDir, `runner-${hash}.pid`)
}

function parseDesired(value: unknown): RunnerDesired[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const entry = item as { path?: unknown; concurrency?: unknown; labels?: unknown }
    if (typeof entry.path !== 'string' || !entry.path.trim()) return []
    const concurrency =
      typeof entry.concurrency === 'number' &&
      Number.isInteger(entry.concurrency) &&
      entry.concurrency > 0
        ? entry.concurrency
        : undefined
    const labels = Array.isArray(entry.labels)
      ? entry.labels.filter((label): label is string => typeof label === 'string' && !!label)
      : undefined
    return [
      {
        path: entry.path,
        ...(concurrency !== undefined ? { concurrency } : {}),
        ...(labels?.length ? { labels } : {}),
      },
    ]
  })
}

/** The workspaces `runner start` asked this adapter to serve (legacy file). */
export function readRunnerDesired(paths: AdapterPaths): RunnerDesired[] {
  try {
    const parsed = JSON.parse(readFileSync(runnerDesiredPath(paths), 'utf8')) as {
      workspaces?: unknown
    }
    return parseDesired(parsed.workspaces)
  } catch {
    return []
  }
}

export function writeRunnerDesired(paths: AdapterPaths, entries: RunnerDesired[]): void {
  mkdirSync(paths.dataDir, { recursive: true, mode: 0o700 })
  const path = runnerDesiredPath(paths)
  const temporary = `${path}.tmp`
  writeFileSync(
    temporary,
    `${JSON.stringify({ workspaces: entries, updatedAt: Date.now() }, null, 2)}\n`,
    { mode: 0o600 }
  )
  renameSync(temporary, path)
}

export function readRunnerControl(env: NodeJS.ProcessEnv = process.env): RunnerControlState {
  try {
    const parsed = JSON.parse(readFileSync(runnerControlPath(env), 'utf8')) as {
      auto?: unknown
      workspaces?: unknown
      disabled?: unknown
    }
    return {
      auto: parsed.auto !== false,
      workspaces: parseDesired(parsed.workspaces),
      disabled: Array.isArray(parsed.disabled)
        ? parsed.disabled.filter((path): path is string => typeof path === 'string' && !!path)
        : [],
    }
  } catch {
    return { auto: true, workspaces: [], disabled: [] }
  }
}

export function writeRunnerControl(env: NodeJS.ProcessEnv, state: RunnerControlState): void {
  mkdirSync(managedDir(env), { recursive: true, mode: 0o700 })
  const path = runnerControlPath(env)
  const temporary = `${path}.tmp`
  writeFileSync(
    temporary,
    `${JSON.stringify({ ...state, updatedAt: Date.now() }, null, 2)}\n`,
    { mode: 0o600 }
  )
  renameSync(temporary, path)
}

export function readManagedRunner(env: NodeJS.ProcessEnv = process.env): ManagedRunner | undefined {
  try {
    const parsed = JSON.parse(readFileSync(runnerManagedPidPath(env), 'utf8')) as {
      pid?: unknown
      workspaces?: unknown
      startedAt?: unknown
    }
    if (typeof parsed.pid !== 'number') return undefined
    return {
      pid: parsed.pid,
      workspaces: Array.isArray(parsed.workspaces)
        ? parsed.workspaces.filter((path): path is string => typeof path === 'string')
        : [],
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : 0,
    }
  } catch {
    return undefined
  }
}

function writeManagedRunner(env: NodeJS.ProcessEnv, runner: ManagedRunner): void {
  mkdirSync(managedDir(env), { recursive: true, mode: 0o700 })
  const path = runnerManagedPidPath(env)
  const temporary = `${path}.tmp`
  writeFileSync(temporary, `${JSON.stringify(runner, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, path)
}

export function readRunnerLock(env: NodeJS.ProcessEnv = process.env): RunnerLock | undefined {
  try {
    const parsed = JSON.parse(readFileSync(runnerLockPath(env), 'utf8')) as {
      pid?: unknown
      owner?: unknown
      adapter?: unknown
      childPid?: unknown
      startedAt?: unknown
    }
    if (typeof parsed.pid !== 'number' || typeof parsed.owner !== 'string') return undefined
    return {
      pid: parsed.pid,
      owner: parsed.owner,
      adapter: typeof parsed.adapter === 'string' ? parsed.adapter : '',
      ...(typeof parsed.childPid === 'number' ? { childPid: parsed.childPid } : {}),
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : 0,
    }
  } catch {
    return undefined
  }
}

function writeRunnerLock(env: NodeJS.ProcessEnv, lock: RunnerLock): void {
  mkdirSync(managedDir(env), { recursive: true, mode: 0o700 })
  const path = runnerLockPath(env)
  const temporary = `${path}.tmp`
  writeFileSync(temporary, `${JSON.stringify(lock, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, path)
}

/** Merge live harness workspaces, explicit requests, and sticky stops. */
export function mergeRunnerDesired(
  control: RunnerControlState,
  harness: readonly RunnerDesired[]
): RunnerDesired[] {
  const map = new Map<string, RunnerDesired>()
  if (control.auto) {
    for (const entry of harness) map.set(resolve(entry.path), { path: entry.path })
  }
  for (const entry of control.workspaces) {
    map.set(resolve(entry.path), entry)
  }
  for (const path of control.disabled) {
    map.delete(resolve(path))
  }
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path))
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function terminate(pid: number): void {
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    // Already gone.
  }
}

async function waitForExit(pid: number): Promise<boolean> {
  const deadline = Date.now() + STOP_WAIT_MS
  while (Date.now() < deadline) {
    if (!alive(pid)) return true
    await new Promise((done) => setTimeout(done, 100))
  }
  return !alive(pid)
}

/** Runner children this adapter recorded, whether or not their processes live. */
export function listRunnerChildren(paths: AdapterPaths): RunnerChild[] {
  let names: string[]
  try {
    names = readdirSync(paths.dataDir)
  } catch {
    return []
  }
  const children: RunnerChild[] = []
  for (const name of names) {
    if (!name.startsWith('runner-') || !name.endsWith('.pid')) continue
    const hash = name.slice('runner-'.length, -'.pid'.length)
    if (!hash) continue
    const child = readChild(paths, hash)
    if (child) children.push(child)
  }
  return children
}

function readChild(paths: AdapterPaths, hash: string): RunnerChild | undefined {
  try {
    const parsed = JSON.parse(readFileSync(childPidPath(paths, hash), 'utf8')) as {
      pid?: unknown
      workspace?: unknown
    }
    if (typeof parsed.pid !== 'number' || typeof parsed.workspace !== 'string') return undefined
    return { hash, pid: parsed.pid, workspace: parsed.workspace }
  } catch {
    return undefined
  }
}

function removeChild(paths: AdapterPaths, hash: string): void {
  rmSync(childPidPath(paths, hash), { force: true })
}

/**
 * Stop the legacy per-workspace runner children an older adapter daemon left
 * behind. The machine-wide runner is tracked in `runner-managed/runner.pid`.
 */
export async function stopRunnerChildren(
  paths: AdapterPaths,
  options: { workspace?: string } = {}
): Promise<number[]> {
  const wanted = options.workspace ? runnerWorkspaceHash(options.workspace) : undefined
  const stopped: number[] = []
  for (const child of listRunnerChildren(paths)) {
    if (wanted !== undefined && child.hash !== wanted) continue
    if (alive(child.pid)) {
      terminate(child.pid)
      await waitForExit(child.pid)
      stopped.push(child.pid)
    }
    removeChild(paths, child.hash)
  }
  return stopped
}

/** Stop the one machine-wide runner child, if any daemon recorded one. */
export async function stopRunnerChild(env: NodeJS.ProcessEnv = process.env): Promise<number[]> {
  const managed = readManagedRunner(env)
  if (!managed) return []
  if (alive(managed.pid)) {
    terminate(managed.pid)
    await waitForExit(managed.pid)
  }
  rmSync(runnerManagedPidPath(env), { force: true })
  return [managed.pid]
}

export type RunnerSupervisorOptions = {
  /** Adapter kind; it competes with peer daemons for the machine runner. */
  name: string
  paths: AdapterPaths
  env?: NodeJS.ProcessEnv
  intervalMs?: number
  log?: (message: string) => void
  /** Test override for the runner child spawn. */
  spawnChild?: (command: string, args: string[]) => ChildProcess
}

/**
 * The adapter daemon owns the script-runner topology on its machine. Each
 * reconcile pass derives the desired workspaces from live harness
 * registrations for this machine, the explicit `runner start` entries, and the
 * sticky disabled list. One process serves all of them; daemons coordinate
 * through a machine lock so a host never runs two runners.
 */
export class RunnerSupervisor {
  private readonly name: string
  private readonly paths: AdapterPaths
  private readonly env: NodeJS.ProcessEnv
  private readonly intervalMs: number
  private readonly log: (message: string) => void
  private readonly spawnChild: (command: string, args: string[]) => ChildProcess
  private timer?: NodeJS.Timeout
  private tracked?: { pid: number }
  private backoff?: { failures: number; nextAt: number }
  private stopping = false
  private reconciling = false
  private bootstrapped = false
  private lastWorkspaces: string | undefined
  /** Identifies this supervisor instance in the machine lock across restarts. */
  private readonly ownerId = randomUUID()

  constructor(options: RunnerSupervisorOptions) {
    this.name = options.name
    this.paths = options.paths
    this.env = options.env ?? process.env
    this.intervalMs = options.intervalMs ?? RECONCILE_MS
    this.log = options.log ?? (() => {})
    this.spawnChild =
      options.spawnChild ??
      ((command, args) => {
        mkdirSync(managedDir(this.env), { recursive: true, mode: 0o700 })
        const log = openSync(runnerManagedLogPath(this.env), 'a', 0o600)
        try {
          return spawn(command, args, {
            detached: false,
            stdio: ['ignore', log, log],
            env: this.env,
            windowsHide: true,
          })
        } finally {
          closeSync(log)
        }
      })
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.reconcile(), this.intervalMs)
    this.timer.unref()
    void this.reconcile()
  }

  async stop(): Promise<void> {
    this.stopping = true
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    const lock = readRunnerLock(this.env)
    const otherOwner = lock !== undefined && lock.owner !== this.ownerId && alive(lock.pid)
    if (!otherOwner) {
      await this.stopChild()
      this.releaseLock()
    }
    this.tracked = undefined
  }

  async reconcile(): Promise<void> {
    if (this.reconciling || this.stopping) return
    this.reconciling = true
    try {
      await this.bootstrap()
      const control = readRunnerControl(this.env)
      const harness = control.auto ? await this.hostedHarnessWorkspaces() : []
      const desired = mergeRunnerDesired(control, harness)
      const keepAlive = control.auto || control.workspaces.length > 0

      if (!this.claimLock()) {
        this.log('another adapter already owns the machine runner')
        return
      }

      if (!keepAlive && desired.length === 0) {
        await this.stopChild()
        this.releaseLock()
        return
      }

      const existing = readManagedRunner(this.env)
      if (existing && alive(existing.pid)) {
        this.tracked = { pid: existing.pid }
        this.writeWorkspaces(desired)
        writeManagedRunner(this.env, {
          pid: existing.pid,
          workspaces: desired.map((entry) => entry.path),
          startedAt: existing.startedAt,
        })
        this.refreshLock(existing.pid)
        this.backoff = undefined
        return
      }
      if (existing) rmSync(runnerManagedPidPath(this.env), { force: true })
      this.tracked = undefined
      if (this.backoff && this.backoff.nextAt > Date.now()) return

      this.writeWorkspaces(desired)
      this.spawn(desired)
    } finally {
      this.reconciling = false
    }
  }

  private async bootstrap(): Promise<void> {
    if (this.bootstrapped) return
    this.bootstrapped = true
    if (!existsSync(runnerControlPath(this.env))) {
      const legacy = readRunnerDesired(this.paths)
      if (legacy.length) {
        writeRunnerControl(this.env, { auto: true, workspaces: legacy, disabled: [] })
        this.log(`migrated ${legacy.length} legacy workspace(s) into the shared runner state`)
      }
    }
    // A daemon upgrade must not leave the old per-workspace children running.
    await stopRunnerChildren(this.paths)
  }

  private async hostedHarnessWorkspaces(): Promise<RunnerDesired[]> {
    const token = engineToken(this.env)
    if (!token) return []
    try {
      const client = new RunnerClient({ url: engineURL(this.env), token, timeoutMs: 3_000 })
      const rows = await client.adapters()
      const machine = hostname()
      const now = Date.now()
      const seen = new Map<string, RunnerDesired>()
      for (const row of rows) {
        if (row.role !== 'harness' || row.machine !== machine) continue
        const heartbeat = Date.parse(row.heartbeat_at)
        if (!Number.isFinite(heartbeat) || now - heartbeat > RUNNER_STALE_MS) continue
        seen.set(resolve(row.workspace), { path: row.workspace })
      }
      return [...seen.values()]
    } catch {
      return []
    }
  }

  private ownsLock(): boolean {
    return readRunnerLock(this.env)?.owner === this.ownerId
  }

  /** One machine-wide runner across every adapter daemon on the host. */
  private claimLock(): boolean {
    const current = readRunnerLock(this.env)
    if (current && current.owner !== this.ownerId && alive(current.pid)) return false
    this.refreshLock(this.tracked?.pid)
    return true
  }

  private refreshLock(childPid?: number): void {
    writeRunnerLock(this.env, {
      pid: process.pid,
      owner: this.ownerId,
      adapter: this.name,
      ...(childPid !== undefined ? { childPid } : {}),
      startedAt: Date.now(),
    })
  }

  private releaseLock(): void {
    if (this.ownsLock()) rmSync(runnerLockPath(this.env), { force: true })
  }

  private writeWorkspaces(desired: RunnerDesired[]): void {
    const signature = JSON.stringify(desired)
    if (signature === this.lastWorkspaces) return
    mkdirSync(managedDir(this.env), { recursive: true, mode: 0o700 })
    const path = runnerWorkspacesPath(this.env)
    const temporary = `${path}.tmp`
    writeFileSync(
      temporary,
      `${JSON.stringify({ workspaces: desired, updatedAt: Date.now() }, null, 2)}\n`,
      { mode: 0o600 }
    )
    renameSync(temporary, path)
    this.lastWorkspaces = signature
  }

  private spawn(desired: RunnerDesired[]): void {
    try {
      const args = selfCommand(selfEntry(), '__runner', [
        '--workspaces-file',
        runnerWorkspacesPath(this.env),
      ])
      const proc = this.spawnChild(process.execPath, args)
      if (proc.pid === undefined) throw new Error('the runner child has no pid')
      writeManagedRunner(this.env, {
        pid: proc.pid,
        workspaces: desired.map((entry) => entry.path),
        startedAt: Date.now(),
      })
      this.tracked = { pid: proc.pid }
      this.refreshLock(proc.pid)
      this.backoff = undefined
      proc.once('exit', () => {
        if (!this.tracked || this.tracked.pid !== proc.pid) return
        this.tracked = undefined
        const managed = readManagedRunner(this.env)
        if (managed?.pid === proc.pid) rmSync(runnerManagedPidPath(this.env), { force: true })
        if (this.stopping) return
        const failures = (this.backoff?.failures ?? 0) + 1
        const delay = Math.min(BACKOFF_BASE_MS * 2 ** (failures - 1), BACKOFF_MAX_MS)
        this.backoff = { failures, nextAt: Date.now() + delay }
        this.log(`the machine runner exited; retrying in ${Math.round(delay / 1000)}s`)
      })
      this.log(`started the machine runner (pid ${proc.pid})`)
    } catch (cause) {
      this.releaseLock()
      this.log(
        `could not start the machine runner: ${
          cause instanceof Error ? cause.message : String(cause)
        }`
      )
    }
  }

  private async stopChild(): Promise<void> {
    const managed = readManagedRunner(this.env)
    const pid = this.tracked?.pid ?? managed?.pid
    if (pid !== undefined) {
      if (alive(pid)) {
        terminate(pid)
        await waitForExit(pid)
      }
      const current = readManagedRunner(this.env)
      if (current?.pid === pid) rmSync(runnerManagedPidPath(this.env), { force: true })
    }
    this.tracked = undefined
    this.lastWorkspaces = undefined
  }
}
