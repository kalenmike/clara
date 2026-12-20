import { randomUUID } from 'node:crypto'
import { claraDataDir } from '../config.ts'
import {
  claimDeviceLock,
  ownsDeviceLock,
  readDeviceLock,
  refreshDeviceLock,
  releaseDeviceLock,
} from './lock.ts'
import {
  deviceLogPath,
  deviceWorkspacesPath,
  isAlive,
  signal,
  waitForExit,
  writeJsonAtomic,
} from './paths.ts'
import {
  CONSUMER_HEARTBEAT_MS,
  CONSUMER_STALE_MS,
  cleanupStaleConsumers,
  liveConsumers,
  readConsumer,
  removeConsumer,
  writeConsumer,
} from './registry.ts'
import { defaultSpawnChild } from './spawn.ts'
import {
  mergeRunnerDesired,
  readDisabled,
  readManagedRunner,
  removeManagedRunner,
  writeManagedRunner,
} from './state.ts'
import type {
  DeviceRunnerBackoff,
  DeviceRunnerManagerOptions,
  DeviceRunnerStatus,
  DeviceRunnerWorkspace,
  ManagedRunner,
  RunnerConsumer,
  SpawnChild,
} from './types.ts'

const RECONCILE_MS = 5_000
const BACKOFF_BASE_MS = 5_000
const BACKOFF_MAX_MS = 5 * 60_000
const STOP_WAIT_MS = 5_000
const KILL_WAIT_MS = 1_000

/**
 * Owns the one script-runner child for this device.
 *
 * Consumers register the workspaces they want served; the manager merges them
 * under a machine lock, spawns a detached child that can outlive any single
 * consumer, and lets the next owner adopt that child through `runner.pid`.
 */
export class DeviceRunnerManager {
  private readonly env: NodeJS.ProcessEnv
  private readonly intervalMs: number
  private readonly consumerStaleMs: number
  private readonly log: (message: string) => void
  private readonly childCommand: (workspacesFile: string) => { command: string; args: string[] }
  private readonly spawnChild: SpawnChild
  private readonly now: () => number
  /** Identifies this manager instance in the machine lock across restarts. */
  private readonly ownerId = randomUUID()
  private readonly registeredConsumers = new Set<string>()
  private timer?: NodeJS.Timeout
  private tracked?: { pid: number }
  /** The pid this manager spawned directly, so its `exit` event is observable. */
  private spawnedPid?: number
  private backoff?: DeviceRunnerBackoff
  private failures = 0
  private stopping = false
  private running?: Promise<void>
  private lastConsumerHeartbeat = 0
  private lastWorkspaces: string | undefined
  /** Observed other owner and child pid, so repeated reconciles log once. */
  private otherOwnerSignature: string | undefined

  constructor(options: DeviceRunnerManagerOptions) {
    const baseEnv = options.env ?? process.env
    const dataDir = options.dataDir ?? claraDataDir(baseEnv)
    this.env = { ...baseEnv, CLARA_DATA_DIR: dataDir }
    this.intervalMs = options.intervalMs ?? RECONCILE_MS
    this.consumerStaleMs = options.consumerStaleMs ?? CONSUMER_STALE_MS
    this.log = options.log ?? (() => {})
    this.childCommand = options.childCommand
    this.spawnChild = options.spawnChild ?? defaultSpawnChild
    this.now = options.now ?? Date.now
  }

  start(): void {
    if (this.timer) return
    this.stopping = false
    this.otherOwnerSignature = undefined
    this.timer = setInterval(
      () => void this.reconcile().catch((error: unknown) => this.logReconcileError(error)),
      this.intervalMs
    )
    this.timer.unref()
    void this.reconcile().catch((error: unknown) => this.logReconcileError(error))
  }

  /**
   * Stop the reconcile loop. When peers still want a runner, release the lock
   * so one of them can take over but leave the detached child alone. With no
   * live consumers left, stop the child and release the lock.
   */
  async stop(): Promise<void> {
    this.stopping = true
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    await this.running?.catch(() => {})
    if (!this.ownsLock()) return
    if (this.liveConsumers().length > 0) {
      this.releaseLock()
      return
    }
    await this.stopChild()
    this.releaseLock()
  }

  async registerConsumer(consumer: RunnerConsumer): Promise<void> {
    writeConsumer(this.env, { ...consumer, updatedAt: this.now() })
    this.registeredConsumers.add(consumer.id)
    await this.reconcile()
  }

  async releaseConsumer(id: string): Promise<void> {
    this.registeredConsumers.delete(id)
    removeConsumer(this.env, id)
    await this.reconcile()
  }

  async reconcile(): Promise<void> {
    if (this.stopping) return
    if (this.running) return this.running
    this.running = this.reconcileOnce().finally(() => {
      this.running = undefined
    })
    return this.running
  }

  status(): DeviceRunnerStatus {
    const consumers = this.liveConsumers()
    const managed = readManagedRunner(this.env)
    const childPid = managed?.pid ?? this.tracked?.pid
    const disabled = readDisabled(this.env)
    const lock = readDeviceLock(this.env)
    return {
      owner: lock?.owner === this.ownerId,
      ...(lock ? { lock } : {}),
      ...(childPid !== undefined ? { childPid } : {}),
      childRunning: childPid !== undefined && isAlive(childPid),
      consumers,
      workspaces: mergeRunnerDesired(consumers, disabled),
      disabled,
      ...(this.backoff ? { backoff: { ...this.backoff } } : {}),
    }
  }

  private async reconcileOnce(): Promise<void> {
    const now = this.now()
    this.heartbeatConsumers(now)
    cleanupStaleConsumers(this.env, now, this.consumerStaleMs)
    const consumers = this.liveConsumers(now)
    const desired = mergeRunnerDesired(consumers, readDisabled(this.env))

    if (consumers.length === 0) {
      this.otherOwnerSignature = undefined
      if (this.ownsLock()) {
        await this.stopChild()
        this.releaseLock()
      }
      return
    }

    const lock = readDeviceLock(this.env)
    if (lock && lock.owner !== this.ownerId && isAlive(lock.pid)) {
      const managed = readManagedRunner(this.env)
      const signature = `${lock.owner}:${managed?.pid ?? 'none'}`
      if (this.otherOwnerSignature !== signature) {
        this.otherOwnerSignature = signature
        this.log(
          managed
            ? `another consumer owns the device runner (child pid ${managed.pid})`
            : 'another consumer owns the device runner'
        )
      }
      return
    }
    this.otherOwnerSignature = undefined

    if (!this.ownsLock()) {
      const claimed = claimDeviceLock(this.env, { owner: this.ownerId, adapter: 'device' })
      if (!claimed) {
        this.log('could not claim the device runner lock')
        return
      }
    }

    this.writeWorkspaces(desired)
    if (!this.refreshLock()) {
      this.log('lost the device runner lock')
      return
    }

    const managed = readManagedRunner(this.env)
    if (managed) {
      if (isAlive(managed.pid)) {
        this.adopt(managed, desired)
        return
      }
      removeManagedRunner(this.env, managed.pid)
      if (this.spawnedPid === managed.pid) return
      this.scheduleBackoff(now)
    }

    if (this.backoff && this.backoff.nextAt > now) return
    this.spawn(desired)
  }

  private liveConsumers(now: number = this.now()): RunnerConsumer[] {
    return liveConsumers(this.env, now, this.consumerStaleMs)
  }

  private heartbeatConsumers(now: number): void {
    if (now - this.lastConsumerHeartbeat < CONSUMER_HEARTBEAT_MS) return
    this.lastConsumerHeartbeat = now
    for (const id of [...this.registeredConsumers]) {
      const current = readConsumer(this.env, id)
      if (!current) {
        this.registeredConsumers.delete(id)
        continue
      }
      writeConsumer(this.env, { ...current, updatedAt: now })
    }
  }

  private writeWorkspaces(desired: DeviceRunnerWorkspace[]): void {
    const signature = JSON.stringify(desired)
    if (signature === this.lastWorkspaces) return
    writeJsonAtomic(deviceWorkspacesPath(this.env), {
      workspaces: desired,
      updatedAt: Date.now(),
    })
    this.lastWorkspaces = signature
  }

  private adopt(managed: ManagedRunner, desired: DeviceRunnerWorkspace[]): void {
    this.tracked = { pid: managed.pid }
    this.spawnedPid = undefined
    this.backoff = undefined
    this.failures = 0
    const paths = desired.map((entry) => entry.path)
    if (JSON.stringify(paths) !== JSON.stringify(managed.workspaces)) {
      writeManagedRunner(this.env, {
        pid: managed.pid,
        workspaces: paths,
        startedAt: managed.startedAt,
      })
    }
    this.refreshLock(managed.pid)
    this.log(`adopted the device runner (pid ${managed.pid})`)
  }

  private spawn(desired: DeviceRunnerWorkspace[]): void {
    try {
      const { command, args } = this.childCommand(deviceWorkspacesPath(this.env))
      const proc = this.spawnChild(command, args, {
        env: this.env,
        logPath: deviceLogPath(this.env),
      })
      const pid = proc.pid
      if (pid === undefined) throw new Error('the runner child has no pid')
      writeManagedRunner(this.env, {
        pid,
        workspaces: desired.map((entry) => entry.path),
        startedAt: this.now(),
      })
      this.tracked = { pid }
      this.spawnedPid = pid
      this.backoff = undefined
      this.refreshLock(pid)
      proc.once('exit', () => this.onChildExit(pid))
      this.log(`started the device runner (pid ${pid})`)
    } catch (cause) {
      this.releaseLock()
      this.log(
        `could not start the device runner: ${
          cause instanceof Error ? cause.message : String(cause)
        }`
      )
    }
  }

  private onChildExit(pid: number): void {
    if (!this.tracked || this.tracked.pid !== pid) return
    this.tracked = undefined
    if (this.spawnedPid === pid) this.spawnedPid = undefined
    removeManagedRunner(this.env, pid)
    if (this.stopping) return
    this.scheduleBackoff(this.now())
  }

  private logReconcileError(error: unknown): void {
    this.log(
      `the device runner reconcile failed: ${error instanceof Error ? error.message : String(error)}`
    )
  }

  private scheduleBackoff(now: number): void {
    this.failures += 1
    const delay = Math.min(BACKOFF_BASE_MS * 2 ** (this.failures - 1), BACKOFF_MAX_MS)
    this.backoff = { failures: this.failures, nextAt: now + delay }
    this.log(`the device runner exited; retrying in ${Math.round(delay / 1000)}s`)
  }

  private async stopChild(): Promise<void> {
    const managed = readManagedRunner(this.env)
    const pid = this.tracked?.pid ?? managed?.pid
    this.tracked = undefined
    this.spawnedPid = undefined
    if (pid !== undefined) {
      if (isAlive(pid)) {
        signal(pid, 'SIGTERM')
        const exited = await waitForExit(pid, STOP_WAIT_MS)
        if (!exited && isAlive(pid)) {
          signal(pid, 'SIGKILL')
          await waitForExit(pid, KILL_WAIT_MS)
        }
      }
      removeManagedRunner(this.env, pid)
    }
    this.lastWorkspaces = undefined
    this.failures = 0
    this.backoff = undefined
  }

  private ownsLock(): boolean {
    return ownsDeviceLock(this.env, this.ownerId)
  }

  private refreshLock(childPid?: number): boolean {
    return refreshDeviceLock(this.env, this.ownerId, childPid) !== undefined
  }

  private releaseLock(): void {
    releaseDeviceLock(this.env, this.ownerId)
  }
}
