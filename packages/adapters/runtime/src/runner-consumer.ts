import { hostname } from 'node:os'
import type { ClaraHarnessRunnerDetails, ClaraRunnerLogsResponse } from '@clara/api-contract'
import { createLogger } from '@clara/logging'
import { readLogTail } from '@clara/logging/tail'
import { resolve } from 'node:path'
import {
  DeviceRunnerManager,
  RUNNER_STALE_MS,
  RunnerClient,
  claraDataDir,
  deviceLogPath,
  engineToken,
  engineURL,
  readDisabled,
  isAlive,
  readEngineEndpoint,
  readManagedRunner,
  runnerSnapshots,
  stopIdleDeviceRunner,
  type DeviceRunnerManagerOptions,
  type DeviceRunnerStatus,
  type EngineAdapterRow,
  type RunnerConsumer,
} from '@clara/runner'
import {
  disableRunnerWorkspace,
  ensureRunnerControl,
  stopLegacyRunnerChildren,
  writeRunnerControl,
  type AdapterRunnerControl,
  type RunnerDesired,
} from './runner-legacy.ts'
import { selfCommand, selfEntry } from './service.ts'
import type { AdapterPaths } from './types.ts'

export type { AdapterRunnerControl } from './runner-legacy.ts'

const REFRESH_MS = 10_000

/** The last engine answer, kept so reading details never calls the engine. */
type EngineView = {
  url: string
  reachable: boolean
  error: string | null
  rows: EngineAdapterRow[]
}

type EngineProbe = { reachable: false } | { reachable: true; harness: RunnerDesired[] }

export type AdapterRunnerConsumerOptions = {
  /** Adapter kind; it names the consumer and competes with peers for the runner. */
  name: string
  paths: AdapterPaths
  env?: NodeJS.ProcessEnv
  log?: (message: string) => void
  errorLog?: (message: string) => void
  /** Wrapper refresh interval. Defaults to 10s. */
  intervalMs?: number
  /** Test seam for the device manager (spawnChild, intervalMs, now, dataDir). */
  managerOptions?: Partial<DeviceRunnerManagerOptions>
}

export type AdapterRunnerStatus = {
  control: AdapterRunnerControl
  device: DeviceRunnerStatus
  log: string
}

/**
 * Bridges one adapter daemon to the device runner.
 *
 * The daemon no longer owns a runner child. It publishes a consumer that lists
 * the workspaces it wants served; `DeviceRunnerManager` merges every consumer
 * on the machine, elects one owner, and keeps a single detached child alive.
 */
export class AdapterRunnerConsumer {
  private readonly name: string
  private readonly paths: AdapterPaths
  private readonly env: NodeJS.ProcessEnv
  private readonly log: (message: string) => void
  private readonly errorLog: (message: string) => void
  private readonly intervalMs: number
  private readonly consumerId: string
  private readonly manager: DeviceRunnerManager
  private timer?: NodeJS.Timeout
  private bootstrapPromise?: Promise<AdapterRunnerControl>
  private running?: Promise<void>
  private registered = false
  private engine?: EngineView
  private stopping = false

  constructor(options: AdapterRunnerConsumerOptions) {
    this.name = options.name
    this.paths = options.paths
    const managerOptions = options.managerOptions ?? {}
    const baseEnv = options.env ?? process.env
    const dataDir = managerOptions.dataDir ?? claraDataDir(baseEnv)
    this.env = { ...baseEnv, CLARA_DATA_DIR: dataDir }
    const logger = createLogger('adapter')
    this.log = options.log ?? ((message) => logger.info(message))
    this.errorLog = options.errorLog ?? options.log ?? ((message) => logger.error(message))
    this.intervalMs = options.intervalMs ?? REFRESH_MS
    this.consumerId = `adapter:${options.name}:${process.pid}`
    this.manager = new DeviceRunnerManager({
      dataDir,
      env: this.env,
      log: managerOptions.log ?? this.log,
      childCommand:
        managerOptions.childCommand ??
        ((workspacesFile) => ({
          command: process.execPath,
          args: selfCommand(selfEntry(), '__runner', ['--workspaces-file', workspacesFile]),
        })),
      ...(managerOptions.intervalMs !== undefined ? { intervalMs: managerOptions.intervalMs } : {}),
      ...(managerOptions.consumerStaleMs !== undefined
        ? { consumerStaleMs: managerOptions.consumerStaleMs }
        : {}),
      ...(managerOptions.spawnChild ? { spawnChild: managerOptions.spawnChild } : {}),
      ...(managerOptions.now ? { now: managerOptions.now } : {}),
    })
  }

  start(): void {
    if (this.timer) return
    this.stopping = false
    this.timer = setInterval(
      () => void this.reconcile().catch((error: unknown) => this.logError(error)),
      this.intervalMs
    )
    this.timer.unref()
    this.manager.start()
    void this.bootstrap()
      .then(() => this.reconcile())
      .catch((error: unknown) => this.logError(error))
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
      await this.manager.stop()
      // The daemon may not have been the lock owner. If it was the last
      // consumer, reclaim a stale lock and stop the orphaned child.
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

  status(): AdapterRunnerStatus {
    return {
      control: this.readControl(),
      device: this.manager.status(),
      log: deviceLogPath(this.env),
    }
  }

  readControl(): AdapterRunnerControl {
    return ensureRunnerControl(this.paths, this.env)
  }

  writeControl(control: AdapterRunnerControl): void {
    writeRunnerControl(this.paths, control)
  }

  /** When the machine's runner child started, if one is recorded. */
  managedStartedAt(): number | undefined {
    return readManagedRunner(this.env)?.startedAt
  }

  /** Stop the runner child when no consumer on the machine still wants it. */
  stopIdle(): Promise<number | undefined> {
    return stopIdleDeviceRunner(this.env)
  }

  /** The full device report, built from local files and the last engine probe. */
  details(): ClaraHarnessRunnerDetails {
    const device = this.manager.status()
    const managed = readManagedRunner(this.env)
    const machine = hostname()
    const engine = this.engine
    return {
      machine,
      engine: {
        url: engine?.url ?? engineURL(this.env),
        reachable: engine?.reachable ?? false,
        error: engine ? engine.error : 'The engine has not been checked yet.',
        route: engineRoute(this.env),
      },
      device: {
        managed: managed && isAlive(managed.pid) ? managed : null,
        lock: device.lock ?? null,
        consumers: device.consumers.map((consumer) => ({
          ...consumer,
          workspaces: consumer.workspaces.map((workspace) => ({ ...workspace })),
        })),
        desired: device.workspaces.map((workspace) => ({ ...workspace })),
        disabled: device.disabled,
        log: deviceLogPath(this.env),
      },
      // Each machine shows its own registrations; the engine lists them all.
      runners: runnerSnapshots(engine?.rows ?? [])
        .filter((runner) => runner.machine === machine)
        .map((runner) => ({
          ...runner,
          machine,
          platform: runner.platform ?? '',
          version: runner.version ?? '',
        })),
    }
  }

  /** Keep one workspace stopped on this device while the others go on. */
  async stopWorkspace(workspace: string): Promise<void> {
    disableRunnerWorkspace(
      this.readControl(),
      (control) => this.writeControl(control),
      this.env,
      workspace
    )
    // A pass that began before the write may still publish the old list.
    await this.running?.catch(() => {})
    await this.reconcile()
  }

  logs(tail: number): ClaraRunnerLogsResponse {
    const path = deviceLogPath(this.env)
    const read = readLogTail(path, tail)
    return { path, lines: read.lines, truncated: read.truncated }
  }

  private async reconcileOnce(): Promise<void> {
    await this.bootstrap()
    if (this.stopping) return

    const control = this.readControl()
    const probe = await this.probeEngine()
    if (!probe.reachable) {
      await this.release()
      return
    }

    const harness = control.auto ? probe.harness : []
    const desired = withoutDisabled(
      mergeDesired(harness, control.workspaces),
      readDisabled(this.env)
    )
    if (desired.length === 0) {
      await this.release()
      return
    }

    const consumer: RunnerConsumer = {
      id: this.consumerId,
      kind: 'adapter',
      name: this.name,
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

  private bootstrap(): Promise<AdapterRunnerControl> {
    if (!this.bootstrapPromise) {
      this.bootstrapPromise = this.bootstrapOnce().catch((error: unknown) => {
        this.bootstrapPromise = undefined
        throw error
      })
    }
    return this.bootstrapPromise
  }

  private async bootstrapOnce(): Promise<AdapterRunnerControl> {
    const control = ensureRunnerControl(this.paths, this.env)
    const stopped = await stopLegacyRunnerChildren(this.paths)
    if (stopped.length > 0) {
      this.log(`stopped ${stopped.length} legacy per-workspace runner(s)`)
    }
    return control
  }

  private async probeEngine(): Promise<EngineProbe> {
    const token = engineToken(this.env)
    const url = engineURL(this.env)
    if (!token) {
      this.engine = { url, reachable: false, error: 'No engine endpoint is published.', rows: [] }
      return { reachable: false }
    }
    try {
      const client = new RunnerClient({ url, token, timeoutMs: 3_000 })
      const rows = await client.adapters()
      this.engine = { url, reachable: true, error: null, rows }
      const machine = hostname()
      const now = Date.now()
      const seen = new Map<string, RunnerDesired>()
      for (const row of rows) {
        if (row.role !== 'harness' || row.machine !== machine) continue
        const heartbeat = Date.parse(row.heartbeat_at)
        if (!Number.isFinite(heartbeat) || now - heartbeat > RUNNER_STALE_MS) continue
        seen.set(resolve(row.workspace), { path: row.workspace })
      }
      return { reachable: true, harness: [...seen.values()] }
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause)
      this.engine = { url, reachable: false, error, rows: [] }
      return { reachable: false }
    }
  }

  private logError(error: unknown): void {
    this.errorLog(
      `the runner consumer failed: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

/** Mirrors the precedence of `engineURL`. */
function engineRoute(env: NodeJS.ProcessEnv): 'override' | 'direct' | 'proxy' | 'default' {
  if (env.CLARA_ENGINE_URL?.trim() || env.CLARA_ORCHESTRATION_URL?.trim()) return 'override'
  const endpoint = readEngineEndpoint(env)
  if (!endpoint?.url || endpoint.mode === 'none') return 'default'
  return endpoint.mode
}

/** Live harness workspaces first, explicit entries last so they keep their options. */
function mergeDesired(
  live: readonly RunnerDesired[],
  explicit: readonly RunnerDesired[]
): RunnerDesired[] {
  const merged = new Map<string, RunnerDesired>()
  for (const entry of live) {
    const path = resolve(entry.path)
    merged.set(path, { path })
  }
  for (const entry of explicit) {
    const path = resolve(entry.path)
    merged.set(path, { ...entry, path })
  }
  return [...merged.values()].sort((a, b) => a.path.localeCompare(b.path))
}

function withoutDisabled(
  workspaces: readonly RunnerDesired[],
  disabled: readonly string[]
): RunnerDesired[] {
  const off = new Set(disabled.map((path) => resolve(path)))
  return workspaces.filter((entry) => !off.has(resolve(entry.path)))
}
