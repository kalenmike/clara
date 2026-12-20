import { readFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { resolve } from 'node:path'
import { createLogger } from '@clara/logging'
import { engineToken, engineURL } from './config.ts'
import { createRunner, type Runner } from './loop.ts'
import { createMultiRunner, type MultiRunner, type MultiRunnerConfig } from './multi.ts'
import type { RunnerConfig, RunnerLogger, RunnerWorkspace } from './types.ts'

/** How often a multi-workspace child re-reads its workspaces file. */
export const WORKSPACES_POLL_MS = 2_000

export interface MultiRunnerCommandArgs {
  workspace?: string
  workspacesFile?: string
  id?: string
  machine?: string
  concurrency?: number
  labels: string[]
}

export interface MultiRunnerCommandOptions {
  /** Adapter or surface name used in the default runner id. */
  name?: string
  env?: NodeJS.ProcessEnv
  logger?: RunnerLogger
  /** Test seam for the multi-workspace runner implementation. */
  createMultiRunner?: (config: MultiRunnerConfig) => MultiRunner
  /** Test seam for the single-workspace runner implementation. */
  createRunner?: (config: RunnerConfig) => Runner
  /** Test seam for reading the workspaces file. */
  readWorkspaces?: (path: string) => RunnerWorkspace[]
  /** How often the workspaces file is re-read. Defaults to 2s. */
  pollMs?: number
  /** Test seam for installing signal handlers. */
  onSignal?: (signal: NodeJS.Signals, handler: () => void) => void
  /** Test seam for process exit. */
  exit?: (code: number) => void
}

/**
 * Parse the hidden runner command. `--workspaces-file` serves every entry in a
 * file the supervisor rewrites; `--workspace` is the legacy single-workspace
 * form.
 */
export function parseMultiRunnerArgs(args: readonly string[]): MultiRunnerCommandArgs {
  let workspace: string | undefined
  let workspacesFile: string | undefined
  let id: string | undefined
  let machine: string | undefined
  let concurrency: number | undefined
  const labels: string[] = []
  const value = (index: number, flag: string): string => {
    const next = args[index + 1]
    if (!next) throw new Error(`${flag} needs a value`)
    return next
  }
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--workspace') {
      workspace = value(index++, '--workspace')
      continue
    }
    if (arg.startsWith('--workspace=')) {
      workspace = arg.slice('--workspace='.length)
      continue
    }
    if (arg === '--workspaces-file') {
      workspacesFile = value(index++, '--workspaces-file')
      continue
    }
    if (arg.startsWith('--workspaces-file=')) {
      workspacesFile = arg.slice('--workspaces-file='.length)
      continue
    }
    if (arg === '--id') {
      id = value(index++, '--id')
      continue
    }
    if (arg.startsWith('--id=')) {
      id = arg.slice('--id='.length)
      continue
    }
    if (arg === '--machine') {
      machine = value(index++, '--machine')
      continue
    }
    if (arg.startsWith('--machine=')) {
      machine = arg.slice('--machine='.length)
      continue
    }
    if (arg === '--concurrency') {
      const parsed = Number.parseInt(value(index++, '--concurrency'), 10)
      if (!Number.isInteger(parsed) || parsed <= 0) throw new Error('--concurrency needs a number')
      concurrency = parsed
      continue
    }
    if (arg === '--label') {
      const label = value(index++, '--label')
      labels.push(label)
      continue
    }
    throw new Error(`unknown runner option: ${arg}`)
  }
  return {
    ...(workspace ? { workspace } : {}),
    ...(workspacesFile ? { workspacesFile } : {}),
    ...(id ? { id } : {}),
    ...(machine ? { machine } : {}),
    ...(concurrency !== undefined ? { concurrency } : {}),
    labels,
  }
}

/** Accept either `{ workspaces: [...] }` or a bare array of workspace entries. */
export function parseWorkspaces(value: unknown): RunnerWorkspace[] {
  const wrapped = value as { workspaces?: unknown } | null
  const list = Array.isArray(value) ? value : (wrapped?.workspaces ?? [])
  if (!Array.isArray(list)) return []
  return list.flatMap((item) => {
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
      : []
    return [
      {
        path: entry.path,
        ...(concurrency !== undefined ? { concurrency } : {}),
        ...(labels.length ? { labels } : {}),
      },
    ]
  })
}

export function readWorkspacesFile(path: string): RunnerWorkspace[] {
  try {
    return parseWorkspaces(JSON.parse(readFileSync(path, 'utf8')) as unknown)
  } catch {
    return []
  }
}

function defaultRunnerId(name: string | undefined): string {
  const suffix = `${hostname()}-${process.pid}`
  return name ? `clara-runner-${name}-${suffix}` : `clara-runner-${suffix}`
}

type RunnerBase = Omit<RunnerConfig, 'workspace'> & { logger: RunnerLogger }
type StopInstaller = (id: string, stop: () => Promise<void>) => Promise<void>

function createStopInstaller(options: {
  logger: RunnerLogger
  onSignal: (signal: NodeJS.Signals, handler: () => void) => void
  exit: (code: number) => void
}): StopInstaller {
  const { logger, onSignal, exit } = options
  return (id, stop) =>
    new Promise<void>((resolveDone) => {
      let stopping = false
      const once = (): void => {
        if (stopping) return
        stopping = true
        logger.info(`${id} stopping`)
        void stop()
          .catch((error: unknown) => {
            logger.warn(
              `${id} stop failed: ${error instanceof Error ? error.message : String(error)}`
            )
          })
          .then(() => {
            logger.info(`${id} stopped`)
            resolveDone()
            exit(0)
          })
      }
      onSignal('SIGTERM', once)
      onSignal('SIGINT', once)
    })
}

async function startMultiRunner(
  base: RunnerBase,
  file: string,
  options: MultiRunnerCommandOptions,
  installStop: StopInstaller
): Promise<void> {
  const read = options.readWorkspaces ?? readWorkspacesFile
  const factory = options.createMultiRunner ?? createMultiRunner
  const runner = factory({
    ...base,
    idlePollMs: 5_000,
    workspaces: read(file),
    ...(options.createRunner ? { createRunner: options.createRunner } : {}),
  })
  await runner.start()
  base.logger.info(`${runner.id} serving ${runner.status().workspaces.length} workspace(s)`)
  let applying: Promise<void> = Promise.resolve()
  const timer = setInterval(() => {
    applying = applying
      .then(() => runner.setWorkspaces(read(file)))
      .catch((error: unknown) => {
        base.logger.warn(
          `could not update workspaces: ${error instanceof Error ? error.message : String(error)}`
        )
      })
  }, options.pollMs ?? WORKSPACES_POLL_MS)
  // Keep the poll timer referenced: with zero workspaces the child has no other
  // ref'd handles, and unref'ing this timer would let it exit immediately
  // instead of waiting for workspaces to appear in the file.
  return installStop(runner.id, async () => {
    clearInterval(timer)
    await applying.catch(() => {})
    await runner.stop()
  })
}

async function startSingleRunner(
  base: RunnerBase,
  target: string,
  options: MultiRunnerCommandOptions,
  installStop: StopInstaller
): Promise<void> {
  const factory = options.createRunner ?? createRunner
  const runner = factory({ ...base, workspace: target })
  await runner.start()
  base.logger.info(`${runner.id} serving ${target}`)
  return installStop(runner.id, () => runner.stop())
}

/**
 * Run the shared script-runner child. The adapter daemon and the packaged
 * `clara` command both use this entry point so one implementation owns the
 * `__runner` behavior.
 *
 * The engine endpoint is always re-resolved per request: when the daemon
 * restarts it republishes the gateway port and token, and an adopted child must
 * follow without being restarted.
 */
export async function runMultiRunnerCommand(
  argv: readonly string[],
  options: MultiRunnerCommandOptions = {}
): Promise<void> {
  const parsed = parseMultiRunnerArgs(argv)
  const env = options.env ?? process.env
  const logger = options.logger ?? createLogger('runner')
  const exit = options.exit ?? ((code: number) => process.exit(code))
  const onSignal =
    options.onSignal ??
    ((signal: NodeJS.Signals, handler: () => void) => {
      process.once(signal, handler)
    })
  const version = env.CLARA_VERSION?.trim() || env.CLARA_ADAPTER_VERSION?.trim()
  const base: RunnerBase = {
    url: engineURL(env),
    token: engineToken(env),
    resolve: () => ({ url: engineURL(env), token: engineToken(env) }),
    id: parsed.id ?? defaultRunnerId(options.name),
    harness: 'clara-runner',
    machine: parsed.machine ?? hostname(),
    platform: `${process.platform}-${process.arch}`,
    capabilities: ['script'],
    ...(version ? { version } : {}),
    ...(parsed.concurrency !== undefined ? { concurrency: parsed.concurrency } : {}),
    ...(parsed.labels.length ? { labels: parsed.labels } : {}),
    logger,
  }
  const installStop = createStopInstaller({ logger, onSignal, exit })
  if (parsed.workspacesFile) {
    return startMultiRunner(base, resolve(parsed.workspacesFile), options, installStop)
  }
  return startSingleRunner(base, resolve(parsed.workspace ?? process.cwd()), options, installStop)
}
