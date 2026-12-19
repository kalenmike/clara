import { hostname } from 'node:os'
import { createLogger } from '@clara/logging'
import { resolve } from 'node:path'
import {
  DeviceRunnerManager,
  claraDataDir,
  deviceLogPath,
  readDisabled,
  stopIdleDeviceRunner,
  type DeviceRunnerManagerOptions,
  type DeviceRunnerStatus,
  type RunnerConsumer,
  type RunnerWorkspace,
} from '@clara/runner'
import type { ClaraPaths } from '../paths.ts'
import { selfCommand } from '../self.ts'
import {
  ensureHubRunnerControl,
  hubRunnerHeld,
  hubRunnerWorkspace,
  readHubRunnerControl,
  stopLegacyCliRunner,
  type HubRunnerControl,
} from './hub-control.ts'

const DEFAULT_INTERVAL_MS = 5_000

type HubRunnerRole = 'supervisor' | 'daemon'

export type HubRunnerControllerOptions = {
  paths: ClaraPaths
  env?: NodeJS.ProcessEnv
  /** `supervisor` runs in the long-lived CLI; `daemon` is the detached fallback. */
  role: HubRunnerRole
  /** Whether the engine is healthy enough to serve script work. */
  health: () => Promise<boolean>
  log?: (message: string) => void
  /** Controller reconcile interval. Defaults to 5s. */
  intervalMs?: number
  /** Keep the reconcile interval referenced so a daemon stays alive. */
  keepAlive?: boolean
  /** Test seam for the device manager. */
  managerOptions?: Partial<DeviceRunnerManagerOptions>
}

export type HubRunnerStatus = {
  control: HubRunnerControl
  device: DeviceRunnerStatus
  log: string
}

/**
 * Publishes the hub's `hub` consumer to the device runner.
 *
 * The CLI supervisor is the long-lived manager on a hub device. This controller
 * only registers what the hub wants served; `DeviceRunnerManager` merges every
 * consumer, elects one owner, and keeps a single detached child alive.
 */
export class HubRunnerController {
  private readonly paths: ClaraPaths
  private readonly env: NodeJS.ProcessEnv
  private readonly health: () => Promise<boolean>
  private readonly log: (message: string) => void
  private readonly errorLog: (message: string) => void
  private readonly intervalMs: number
  private readonly keepAlive: boolean
  private readonly consumerId: string
  private readonly manager: DeviceRunnerManager
  private timer?: NodeJS.Timeout
  private running?: Promise<void>
  private registered = false
  private stopping = false

  constructor(options: HubRunnerControllerOptions) {
    const managerOptions = options.managerOptions ?? {}
    const baseEnv = options.env ?? process.env
    const dataDir = managerOptions.dataDir ?? claraDataDir(baseEnv)
    this.paths = options.paths
    this.env = { ...baseEnv, CLARA_DATA_DIR: dataDir }
    this.health = options.health
    const logger = createLogger('runner')
    this.log = options.log ?? ((message) => logger.info(message))
    this.errorLog = options.log ?? ((message) => logger.error(message))
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS
    this.keepAlive = options.keepAlive ?? false
    this.consumerId = `hub:${options.role}:${process.pid}`
    this.manager = new DeviceRunnerManager({
      dataDir,
      env: this.env,
      log: managerOptions.log ?? this.log,
      intervalMs: managerOptions.intervalMs ?? this.intervalMs,
      childCommand:
        managerOptions.childCommand ??
        ((workspacesFile) => selfCommand(['__runner', '--workspaces-file', workspacesFile])),
      ...(managerOptions.consumerStaleMs !== undefined
        ? { consumerStaleMs: managerOptions.consumerStaleMs }
        : {}),
      ...(managerOptions.spawnChild ? { spawnChild: managerOptions.spawnChild } : {}),
      ...(managerOptions.now ? { now: managerOptions.now } : {}),
    })
  }

  async start(): Promise<void> {
    if (this.timer) return
    this.stopping = false
    ensureHubRunnerControl(this.paths, this.env)
    await stopLegacyCliRunner(this.env)
    this.manager.start()
    this.timer = setInterval(
      () => void this.reconcile().catch((error: unknown) => this.logError(error)),
      this.intervalMs
    )
    if (!this.keepAlive) this.timer.unref()
    await this.reconcile().catch((error: unknown) => this.logError(error))
  }

  async stop(): Promise<void> {
    this.stopping = true
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    await this.running?.catch(() => {})
    try {
      this.registered = false
      await this.manager.releaseConsumer(this.consumerId)
    } catch (error) {
      this.logError(error)
    } finally {
      await this.manager.stop().catch((error: unknown) => this.logError(error))
      // This controller may not own the lock. If it was the last consumer,
      // reclaim a stale lock and stop the now-orphaned child.
      await stopIdleDeviceRunner(this.env).catch((error: unknown) => this.logError(error))
    }
  }

  reconcile(): Promise<void> {
    if (this.stopping) return Promise.resolve()
    if (this.running) return this.running
    this.running = this.reconcileOnce().finally(() => {
      this.running = undefined
    })
    return this.running
  }

  status(): HubRunnerStatus {
    return {
      control: readHubRunnerControl(this.paths, this.env),
      device: this.manager.status(),
      log: deviceLogPath(this.env),
    }
  }

  private async reconcileOnce(): Promise<void> {
    const control = readHubRunnerControl(this.paths, this.env)
    if (!control.enabled || hubRunnerHeld(this.paths, this.env)) {
      await this.release()
      return
    }
    if (!(await this.health())) {
      await this.release()
      return
    }

    const desired = desiredWorkspaces(this.env, control.workspaces)
    if (desired.length === 0) {
      await this.release()
      return
    }

    const consumer: RunnerConsumer = {
      id: this.consumerId,
      kind: 'hub',
      pid: process.pid,
      machine: hostname(),
      workspaces: desired,
      labels: [],
      capabilities: ['script'],
      updatedAt: Date.now(),
    }
    await this.manager.registerConsumer(consumer)
    this.registered = true
  }

  private async release(): Promise<void> {
    if (!this.registered) return
    this.registered = false
    await this.manager.releaseConsumer(this.consumerId)
  }

  private logError(error: unknown): void {
    this.errorLog(
      `the hub runner consumer failed: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

/** Base workspace first, explicit entries last so they keep their options. */
function desiredWorkspaces(
  env: NodeJS.ProcessEnv,
  explicit: readonly RunnerWorkspace[]
): RunnerWorkspace[] {
  const merged = new Map<string, RunnerWorkspace>()
  const base = hubRunnerWorkspace(env)
  if (base.trim()) {
    const path = resolve(base)
    merged.set(path, { path })
  }
  for (const entry of explicit) {
    const path = resolve(entry.path)
    merged.set(path, { ...entry, path })
  }
  const disabled = new Set(readDisabled(env).map((path) => resolve(path)))
  return [...merged.values()]
    .filter((entry) => !disabled.has(entry.path))
    .sort((a, b) => a.path.localeCompare(b.path))
}
