import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { hostname } from 'node:os'
import { resolve } from 'node:path'
import { createRunner, type Runner } from './loop.ts'
import type {
  MultiRunnerStatus,
  RunnerConfig,
  RunnerWorkspace,
  RunnerWorkspaceStatus,
} from './types.ts'

/** One runner process that serves several workspaces on the same machine. */
export interface MultiRunnerConfig extends Omit<RunnerConfig, 'workspace'> {
  workspaces?: RunnerWorkspace[]
  /** Test seam for the per-workspace runner implementation. */
  createRunner?: (config: RunnerConfig) => Runner
}

export interface MultiRunner {
  readonly id: string
  start(): Promise<void>
  stop(): Promise<void>
  /** Converge to exactly this workspace set, reusing unchanged runners. */
  setWorkspaces(workspaces: readonly RunnerWorkspace[]): Promise<void>
  status(): MultiRunnerStatus
}

type Normalized = {
  path: string
  concurrency?: number
  labels: string[]
}

type Entry = {
  runner: Runner
  config: Normalized
}

function workspaceHash(workspace: string): string {
  return createHash('sha256').update(workspace).digest('hex').slice(0, 12)
}

function sameConfig(a: Normalized, b: Normalized): boolean {
  return (
    a.concurrency === b.concurrency &&
    a.labels.length === b.labels.length &&
    a.labels.every((label, index) => label === b.labels[index])
  )
}

function normalize(entry: RunnerWorkspace): Normalized {
  return {
    path: resolve(entry.path),
    ...(entry.concurrency !== undefined ? { concurrency: entry.concurrency } : {}),
    labels: entry.labels ?? [],
  }
}

/**
 * Run one process for many workspaces. Each workspace gets its own
 * registration, claim loop, and concurrency budget, so a slow script in one
 * checkout never starves another while the machine still pays for one heap.
 */
export function createMultiRunner(config: MultiRunnerConfig): MultiRunner {
  const {
    workspaces: _initialWorkspaces,
    createRunner: createRunnerFor = createRunner,
    ...runnerConfig
  } = config
  const runnerId = config.runnerId ?? config.id ?? `clara-runner-${hostname()}-${process.pid}`
  const logger = config.logger ?? console
  const entries = new Map<string, Entry>()
  let started = false
  let stopped = false

  const create = (workspace: Normalized): Runner => {
    const hash = workspaceHash(workspace.path)
    return createRunnerFor({
      ...runnerConfig,
      workspace: workspace.path,
      id: `${runnerId}:${hash}`,
      runnerId,
      ...(workspace.concurrency !== undefined ? { concurrency: workspace.concurrency } : {}),
      labels: workspace.labels,
      logger,
    })
  }

  const stopEntry = async (entry: Entry): Promise<void> => {
    try {
      await entry.runner.stop()
    } catch (error) {
      logger.warn(
        `[clara-runner] could not stop ${entry.config.path}: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  }

  const setWorkspaces = async (workspaces: readonly RunnerWorkspace[]): Promise<void> => {
    if (stopped) return
    const desired = new Map<string, Normalized>()
    for (const entry of workspaces) {
      const normalized = normalize(entry)
      if (!existsSync(normalized.path)) {
        logger.warn(`[clara-runner] skipping missing workspace ${normalized.path}`)
        continue
      }
      desired.set(normalized.path, normalized)
    }

    const stopping: Entry[] = []
    for (const [path, entry] of [...entries]) {
      const next = desired.get(path)
      if (next && sameConfig(entry.config, next)) continue
      entries.delete(path)
      stopping.push(entry)
    }

    for (const entry of stopping) {
      logger.log(`[clara-runner] dropping ${entry.config.path}`)
      await stopEntry(entry)
    }

    const starting: Promise<void>[] = []
    for (const [path, workspace] of desired) {
      if (entries.has(path)) continue
      const runner = create(workspace)
      entries.set(path, { runner, config: workspace })
      starting.push(
        runner.start().catch((error: unknown) => {
          logger.warn(
            `[clara-runner] could not start ${path}: ${
              error instanceof Error ? error.message : String(error)
            }`
          )
        })
      )
    }
    await Promise.all(starting)
  }

  const stop = async (): Promise<void> => {
    stopped = true
    started = false
    const current = [...entries.values()]
    entries.clear()
    await Promise.all(current.map((entry) => stopEntry(entry)))
  }

  const status = (): MultiRunnerStatus => {
    const workspaces: RunnerWorkspaceStatus[] = []
    let active = 0
    let completed = 0
    let failed = 0
    for (const [path, entry] of entries) {
      const current = entry.runner.status()
      active += current.active
      completed += current.completed
      failed += current.failed
      workspaces.push({
        workspace: path,
        registered: current.registered,
        active: current.active,
        completed: current.completed,
        failed: current.failed,
        ...(current.lastError ? { lastError: current.lastError } : {}),
      })
    }
    return { id: runnerId, runnerId, workspaces, active, completed, failed }
  }

  const start = async (): Promise<void> => {
    if (started && !stopped) return
    started = true
    stopped = false
    await setWorkspaces(_initialWorkspaces ?? [])
  }

  return { id: runnerId, start, stop, setWorkspaces, status }
}
