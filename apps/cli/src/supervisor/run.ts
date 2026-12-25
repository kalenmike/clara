import { spawn, type ChildProcess } from 'node:child_process'
import { appendFileSync, closeSync, mkdirSync, openSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createLogger } from '@clara/logging'
import { clearDeadRuntimeState } from '@clara/runtime-state'
import type { DeviceRunnerManagerOptions } from '@clara/runner'
import { serviceLogPath, type ClaraPaths } from '../paths.ts'
import type { Ports, ServiceName } from '../ports.ts'
import { selfCommand } from '../self.ts'
import {
  clearControlRequest,
  clearControlResult,
  readControlRequest,
  writeControlResult,
  type ControlRequest,
  type ControlResult,
  type ControlServiceResult,
} from '../state/control.ts'
import {
  processAlive,
  readServicesState,
  writeServicesState,
  type ServiceRecord,
  type ServicesState,
} from '../state/services.ts'
import { clearStopRequest, readStopRequest } from '../state/stop-request.ts'
import { clearDeadEnginePid } from '../service/engine-pid.ts'
import { probe, waitFor } from '../service/probe.ts'
import { probeExpectation, SPECS, START_ORDER, STOP_ORDER } from '../service/specs.ts'
import { HubRunnerController } from '../runner/hub-consumer.ts'
import {
  clearHubRunnerHold,
  ensureHubRunnerControl,
  writeHubRunnerControl,
} from '../runner/hub-control.ts'
import { startAdapters } from '../lifecycle/adapters.ts'
import { readComposition } from '../lifecycle/composition.ts'
import { version } from '../version.ts'
import { stopChildren } from './stop-children.ts'

const START_TIMEOUT_MS = 60_000
/** How long one child gets to exit on SIGTERM before every child is killed. */
const CHILD_STOP_GRACE_MS = 4_000
const CHILD_STOP_KILL_MS = 1_500
/**
 * The supervisor always exits within this window. `clara stop` waits longer
 * than this before it escalates, so it never kills a supervisor that is still
 * draining its children.
 */
const SHUTDOWN_DEADLINE_MS = 6_000
const STOP_REQUEST_POLL_MS = 250
const RESTART_WINDOW_MS = 60_000
const MAX_RESTARTS = 3

type SupervisorHooks = {
  spawnService?: (name: ServiceName, env: NodeJS.ProcessEnv) => ChildProcess
  healthy?: (name: ServiceName) => Promise<boolean>
  convergeAdapters?: (paths: ClaraPaths, env: NodeJS.ProcessEnv) => Promise<unknown>
  convergeRunners?: (paths: ClaraPaths, env: NodeJS.ProcessEnv) => Promise<unknown>
  runnerManagerOptions?: Partial<DeviceRunnerManagerOptions>
}

export type SupervisorOptions = {
  services: readonly ServiceName[]
  paths: ClaraPaths
  ports: Ports
  env?: NodeJS.ProcessEnv
  /** Login boot converges local adapters/runners; explicit starts are owned by the CLI. */
  convergeLocal?: boolean
  /** Control/stop request poll interval. */
  pollMs?: number
  /** Test seams; production leaves these unset. */
  hooks?: SupervisorHooks
}

type ChildRecord = {
  child: ChildProcess
  startedAt: number
  restarts: number[]
}

/**
 * The single foreground process that owns the local stack. `clara start`
 * detaches it; a login service runs it directly. It starts services in order,
 * restarts a crashed child a few times, and stops every child within one
 * bounded window when asked to shut down.
 *
 * A running supervisor also honours per-service control requests, so the CLI
 * can start, stop, or restart one service without replacing the whole stack.
 */
export async function runSupervisor(options: SupervisorOptions): Promise<number> {
  const env = options.env ?? process.env
  const names = new Set<ServiceName>(START_ORDER.filter((name) => options.services.includes(name)))
  if (names.size === 0) {
    console.error('No services selected. Expected hub, engine, lab, panel, web, or voice.')
    return 2
  }
  const convergeLocal = options.convergeLocal ?? env.CLARA_SUPERVISE_EXPLICIT !== '1'

  const previous = readServicesState(options.paths.stateFile)
  if (previous && processAlive(previous.supervisor.pid)) {
    // The stack is already owned, so this invocation is done. A login service
    // that starts while a manual stack runs must exit cleanly, not fail and
    // let the init system restart it in a loop.
    console.error(`The Clara stack is already running (supervisor pid ${previous.supervisor.pid}).`)
    return 0
  }

  mkdirSync(options.paths.logDir, { recursive: true, mode: 0o700 })
  writeFileSync(options.paths.supervisorPidFile, `${process.pid}\n`, { mode: 0o600 })
  // A request from a previous supervisor can never name this pid.
  clearStopRequest(options.paths.stopRequestFile)
  clearControlRequest(options.paths.controlRequestFile)
  clearControlResult(options.paths.controlResultFile)
  clearHubRunnerHold(options.paths, env)
  const composition = readComposition(options.paths, env)
  const runnerControl = ensureHubRunnerControl(options.paths, env)
  if (runnerControl.enabled !== composition.runners.hub) {
    writeHubRunnerControl(
      options.paths,
      { ...runnerControl, enabled: composition.runners.hub },
      env
    )
  }

  const startedAt = new Date().toISOString()
  const children = new Map<ServiceName, ChildRecord>()
  const failed = new Set<ServiceName>()
  const stopped = new Set<ServiceName>()
  let shuttingDown = false
  let shutdownCode: number | undefined

  const supervisorLog = join(options.paths.logDir, 'supervisor.log')
  const supervisorLogger = createLogger('supervisor', {
    writer: (line) => {
      appendFileSync(supervisorLog, `${line}\n`, { mode: 0o600 })
    },
  })
  const log = (message: string): void => {
    supervisorLogger.info(message)
  }

  // Windows terminates a child with `child.kill`, so the engine cannot run its
  // pid-file cleanup. Clear only a file that names a dead process; a live
  // engine from another data directory keeps its own file.
  const clearDeadEnginePidFile = (): void => clearDeadEnginePid(options.paths.dataDir)

  const record = (name: ServiceName): ServiceRecord => {
    const child = children.get(name)
    if (child) {
      return {
        pid: child.child.pid ?? null,
        state: 'running',
        port: SPECS[name].port(options.ports),
        startedAt: new Date(child.startedAt).toISOString(),
        restarts: child.restarts.filter((at) => Date.now() - at < RESTART_WINDOW_MS).length,
      }
    }
    if (stopped.has(name)) {
      return { pid: null, state: 'stopped', port: SPECS[name].port(options.ports), restarts: 0 }
    }
    if (failed.has(name)) {
      return { pid: null, state: 'failed', port: SPECS[name].port(options.ports), restarts: 0 }
    }
    if (!names.has(name)) {
      return { pid: null, state: 'stopped', port: SPECS[name].port(options.ports), restarts: 0 }
    }
    return { pid: null, state: 'starting', port: SPECS[name].port(options.ports), restarts: 0 }
  }

  const persist = (): void => {
    const observed = START_ORDER.filter(
      (name) => names.has(name) || children.has(name) || stopped.has(name) || failed.has(name)
    )
    const desired = START_ORDER.filter((name) => names.has(name))
    const state: ServicesState = {
      schemaVersion: 1,
      supervisor: {
        pid: process.pid,
        startedAt,
        services: observed,
        desired,
        state: shuttingDown ? 'stopping' : 'running',
      },
      services: Object.fromEntries(observed.map((name) => [name, record(name)])),
      updatedAt: new Date().toISOString(),
    }
    writeServicesState(options.paths.stateFile, state)
  }

  const healthy = async (name: ServiceName): Promise<boolean> => {
    if (options.hooks?.healthy) return options.hooks.healthy(name)
    const spec = SPECS[name]
    const result = await probe(
      `${spec.url(options.ports)}${spec.healthPath}`,
      probeExpectation(spec)
    )
    return result.ok
  }

  const hubRunner = new HubRunnerController({
    paths: options.paths,
    env,
    role: 'supervisor',
    health: () => healthy('engine'),
    log,
    ...(options.hooks?.runnerManagerOptions
      ? { managerOptions: options.hooks.runnerManagerOptions }
      : {}),
  })

  const reconcileHubRunner = async (): Promise<void> => {
    try {
      await hubRunner.reconcile()
    } catch (cause) {
      log(`hub runner reconcile failed: ${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }

  const exitCleanup = (name: ServiceName, entry: ChildRecord): void => {
    // A start may replace this entry before its exit event arrives.
    if (children.get(name) !== entry) return
    children.delete(name)
    if (shuttingDown || stopped.has(name)) {
      persist()
      return
    }
    const recent = entry.restarts.filter((at) => Date.now() - at < RESTART_WINDOW_MS)
    if (recent.length >= MAX_RESTARTS) {
      failed.add(name)
      log(`${name} exited too often; leaving it failed`)
      persist()
      return
    }
    log(`${name} exited; restarting`)
    entry.restarts.push(Date.now())
    persist()
    setTimeout(() => {
      if (shuttingDown || stopped.has(name) || children.has(name)) return
      void startChild(name, entry.startedAt, entry.restarts).then((ok) => {
        persist()
        if (!ok) log(`${name} did not restart`)
      })
    }, 1_000)
  }

  const startChild = async (
    name: ServiceName,
    originalStart: number,
    restarts: number[] = []
  ): Promise<boolean> => {
    const spec = SPECS[name]
    const childEnv: NodeJS.ProcessEnv = {
      ...env,
      ...spec.env(options.ports),
      CLARA_SERVICE: name,
      CLARA_VERSION: version(),
    }
    let child: ChildProcess
    if (options.hooks?.spawnService) {
      child = options.hooks.spawnService(name, childEnv)
    } else {
      const logFile = serviceLogPath(options.paths.dataDir, name)
      const fd = openSync(logFile, 'a', 0o600)
      try {
        const invocation = selfCommand(['__serve', name])
        child = spawn(invocation.command, invocation.args, {
          env: childEnv,
          stdio: ['ignore', fd, fd],
          windowsHide: true,
        })
      } finally {
        closeSync(fd)
      }
    }
    const entry: ChildRecord = { child, startedAt: originalStart, restarts }
    children.set(name, entry)
    failed.delete(name)
    stopped.delete(name)
    persist()
    child.once('exit', () => exitCleanup(name, entry))

    await waitFor(
      async () => child.exitCode !== null || child.signalCode !== null || (await healthy(name)),
      START_TIMEOUT_MS
    )
    return child.exitCode === null && child.signalCode === null && (await healthy(name))
  }

  const exited = (entry: ChildRecord): boolean =>
    entry.child.exitCode !== null || entry.child.signalCode !== null

  const entryExited = (name: ServiceName): boolean => {
    const entry = children.get(name)
    return !entry || exited(entry)
  }

  let finish: (code: number) => void = () => undefined
  const finished = new Promise<number>((resolve) => {
    finish = resolve
  })
  let stopPolls: NodeJS.Timeout | undefined

  // Control requests wait for the initial start order to finish, so a start
  // never races the cold-start loop for the same child.
  let resolveReady: () => void = () => undefined
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve
  })
  let readyResolved = false
  const markReady = (): void => {
    if (readyResolved) return
    readyResolved = true
    resolveReady()
  }

  /**
   * Signal every child once, wait a single grace window for the whole set,
   * then kill whatever is left. Sequential waits let one stuck service eat the
   * caller's entire stop budget, which is what left orphaned services behind.
   */
  const shutdown = async (code: number): Promise<number> => {
    if (shuttingDown) return shutdownCode ?? code
    shuttingDown = true
    shutdownCode = code
    markReady()
    if (stopPolls) clearInterval(stopPolls)
    stopPolls = undefined
    persist()

    // Release the hub consumer before stopping children so the device runner
    // child exits promptly when the hub was its last consumer.
    await hubRunner.stop()

    const watchdog = setTimeout(() => {
      log(`shutdown did not finish in ${SHUTDOWN_DEADLINE_MS}ms; exiting`)
      clearStopRequest(options.paths.stopRequestFile)
      clearControlRequest(options.paths.controlRequestFile)
      rmSync(options.paths.supervisorPidFile, { force: true })
      rmSync(options.paths.stateFile, { force: true })
      clearDeadEnginePidFile()
      clearDeadRuntimeState()
      process.exit(1)
    }, SHUTDOWN_DEADLINE_MS)

    const targets = STOP_ORDER.filter((name) => children.has(name))
    if (targets.length === 0) {
      log('no services to stop')
    } else {
      log(`stopping ${targets.join(', ')}`)
      const startedStopping = Date.now()
      const result = await stopChildren(
        targets.map((name) => ({
          label: name,
          exited: () => entryExited(name),
          signal: (signal: NodeJS.Signals) => {
            const entry = children.get(name)
            if (entry) entry.child.kill(signal)
          },
        })),
        {
          graceMs: CHILD_STOP_GRACE_MS,
          killMs: CHILD_STOP_KILL_MS,
          onEscalate: (labels) => log(`${labels.join(', ')} did not stop; sending SIGKILL`),
        }
      )
      if (result.graceful) {
        log(`stopped ${targets.join(', ')} in ${Date.now() - startedStopping}ms`)
      } else if (result.survivors.length > 0) {
        log(`${result.survivors.join(', ')} is still running after SIGKILL`)
      }
    }

    clearDeadEnginePidFile()
    clearDeadRuntimeState()
    clearTimeout(watchdog)
    clearStopRequest(options.paths.stopRequestFile)
    clearControlRequest(options.paths.controlRequestFile)
    rmSync(options.paths.supervisorPidFile, { force: true })
    rmSync(options.paths.stateFile, { force: true })
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    log('stopped')
    finish(code)
    return code
  }

  const stopService = async (name: ServiceName): Promise<ControlServiceResult> => {
    const entry = children.get(name)
    if (!names.has(name) && !entry) {
      return { name, state: 'stopped', already: true }
    }

    // Mark it before the signal so the exit handler does not restart it.
    stopped.add(name)
    failed.delete(name)

    if (!entry || exited(entry)) {
      children.delete(name)
      persist()
      return { name, state: 'stopped', already: true }
    }

    log(`stopping ${name}`)
    const result = await stopChildren(
      [
        {
          label: name,
          exited: () => entryExited(name),
          signal: (signal: NodeJS.Signals) => {
            const current = children.get(name)
            if (current) current.child.kill(signal)
          },
        },
      ],
      {
        graceMs: CHILD_STOP_GRACE_MS,
        killMs: CHILD_STOP_KILL_MS,
        onEscalate: (labels) => log(`${labels.join(', ')} did not stop; sending SIGKILL`),
      }
    )
    persist()
    if (result.survivors.length > 0) {
      return { name, state: 'failed', already: false, error: `${name} did not stop` }
    }
    if (name === 'engine') {
      clearDeadEnginePidFile()
      await reconcileHubRunner()
    }
    if (name === 'hub') clearDeadRuntimeState()
    log(`stopped ${name}`)
    return { name, state: 'stopped', already: false }
  }

  const startService = async (name: ServiceName): Promise<ControlServiceResult> => {
    names.add(name)
    stopped.delete(name)
    failed.delete(name)

    const current = children.get(name)
    if (current && !exited(current) && (await healthy(name))) {
      persist()
      return { name, state: 'running', already: true }
    }
    if (current) {
      const stoppedResult = await stopService(name)
      if (stoppedResult.state === 'failed') return stoppedResult
    }

    log(`starting ${name}`)
    const ok = await startChild(name, Date.now())
    persist()
    if (!ok) {
      failed.add(name)
      persist()
      log(`${name} did not become healthy`)
      return { name, state: 'failed', already: false, error: `${name} did not become healthy` }
    }
    log(`${name} is healthy`)
    if (name === 'engine') await reconcileHubRunner()
    return { name, state: 'running', already: false }
  }

  const applyControl = async (request: ControlRequest): Promise<ControlResult> => {
    const results: ControlServiceResult[] = []
    if (request.action === 'stop') {
      for (const name of STOP_ORDER) {
        if (!request.services.includes(name)) continue
        results.push(await stopService(name))
        if (name !== 'hub') names.delete(name)
      }
      persist()
    } else if (request.action === 'restart') {
      const failures = new Map<ServiceName, ControlServiceResult>()
      for (const name of STOP_ORDER) {
        if (!request.services.includes(name)) continue
        const stoppedResult = await stopService(name)
        if (stoppedResult.state === 'failed') failures.set(name, stoppedResult)
      }
      for (const name of START_ORDER) {
        if (!request.services.includes(name)) continue
        const failed = failures.get(name)
        if (failed) results.push(failed)
        else results.push({ ...(await startService(name)), already: false })
      }
      persist()
    } else {
      for (const name of START_ORDER) {
        if (!request.services.includes(name)) continue
        results.push(await startService(name))
      }
    }

    return {
      schemaVersion: 1,
      id: request.id,
      supervisorPid: process.pid,
      action: request.action,
      ok: results.every((item) => item.error === undefined),
      services: results,
      finishedAt: new Date().toISOString(),
    }
  }

  const failedResult = (request: ControlRequest, error: string): ControlResult => ({
    schemaVersion: 1,
    id: request.id,
    supervisorPid: process.pid,
    action: request.action,
    ok: false,
    services: request.services.map((name) => ({
      name,
      state: 'failed',
      already: false,
      error,
    })),
    finishedAt: new Date().toISOString(),
  })

  let controlQueue: Promise<void> = Promise.resolve()
  const answerControl = (request: ControlRequest): void => {
    controlQueue = controlQueue
      .then(() => ready)
      .then(async () => {
        if (shuttingDown) {
          writeControlResult(
            options.paths.controlResultFile,
            failedResult(request, 'The Clara stack is stopping.')
          )
          return
        }
        log(`control ${request.action} ${request.services.join(', ')}`)
        const result = await applyControl(request)
        writeControlResult(options.paths.controlResultFile, result)
        log(`control ${request.action}: ${result.ok ? 'ok' : 'failed'}`)
      })
      .catch((cause: unknown) => {
        const message = cause instanceof Error ? cause.message : String(cause)
        log(`control ${request.action} failed: ${message}`)
        try {
          writeControlResult(options.paths.controlResultFile, failedResult(request, message))
        } catch {
          // The CLI falls back to its timeout message.
        }
      })
  }

  const onSignal = (): void => {
    void shutdown(0)
  }
  // Keep both listeners: a second stop signal during shutdown must not fall
  // through to the default action and kill the supervisor mid-cleanup.
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)

  // Windows delivers `SIGTERM` as an immediate termination, so the CLI also
  // leaves a request file. Honour it only when it names this process.
  stopPolls = setInterval(() => {
    if (shuttingDown) {
      if (stopPolls) clearInterval(stopPolls)
      stopPolls = undefined
      return
    }
    const request = readStopRequest(options.paths.stopRequestFile)
    if (request?.supervisorPid === process.pid) {
      log('stop requested')
      void shutdown(0)
      return
    }
    const control = readControlRequest(options.paths.controlRequestFile)
    if (control?.supervisorPid !== process.pid) return
    // Claim the request before handling it so the next poll cannot repeat it.
    clearControlRequest(options.paths.controlRequestFile)
    answerControl(control)
  }, options.pollMs ?? STOP_REQUEST_POLL_MS)

  persist()
  await hubRunner.start()
  for (const name of names) {
    if (shuttingDown) break
    log(`starting ${name}`)
    const ok = await startChild(name, Date.now())
    if (shuttingDown) break
    if (!ok) {
      log(`${name} did not become healthy`)
      failed.add(name)
      persist()
      if (name === 'hub') {
        await shutdown(1)
        return 1
      }
      continue
    }
    log(`${name} is healthy`)
    if (name === 'engine') await reconcileHubRunner()
    persist()
  }
  markReady()
  await convergeLocalState(convergeLocal, options, env, log, reconcileHubRunner)

  return finished
}

async function convergeLocalState(
  convergeLocal: boolean,
  options: SupervisorOptions,
  env: NodeJS.ProcessEnv,
  log: (message: string) => void,
  reconcileHubRunner: () => Promise<void>
): Promise<void> {
  if (!convergeLocal) {
    await reconcileHubRunner()
    return
  }
  const convergeAdapters =
    options.hooks?.convergeAdapters ??
    ((paths: ClaraPaths, runEnv: NodeJS.ProcessEnv) => startAdapters({ paths, env: runEnv }))
  const convergeRunners =
    options.hooks?.convergeRunners ??
    (async () => {
      await reconcileHubRunner()
    })
  try {
    const result = await convergeAdapters(options.paths, env)
    if (result && typeof result === 'object' && 'ok' in result && result.ok !== true) {
      log('some desired adapters did not start')
    }
  } catch (cause) {
    log(`adapter convergence failed: ${cause instanceof Error ? cause.message : String(cause)}`)
  }
  try {
    await convergeRunners(options.paths, env)
  } catch (cause) {
    log(`runner convergence failed: ${cause instanceof Error ? cause.message : String(cause)}`)
  }
}
