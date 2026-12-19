import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { PanelOrchestrationControl } from '@clara/shared-types'
import {
  baseURL,
  collectStatus,
  controlServices,
  liveServicesState,
  runnerWorkspace,
  startLocalService,
  stopService,
  type ControlResult,
  type StatusReport,
} from '@clara/service-control'
import type { LocalServiceControl } from '../api/context.ts'
import { PanelControlError } from '../panel/controls.ts'

/** The hub waits as long as the CLI does for one supervisor control request. */
const CONTROL_TIMEOUT_MS = 90_000

/** Resolve the built engine, or its source in a development checkout. */
function orchestrationCommand(env: NodeJS.ProcessEnv = process.env): string[] | undefined {
  const configured = env.CLARA_ENGINE_ENTRY?.trim() || env.CLARA_ORCHESTRATOR_ENTRY?.trim()
  if (configured) return commandFor(configured)

  const root = findRepositoryRoot(dirname(fileURLToPath(import.meta.url)))
  if (!root) return undefined

  const built = join(root, 'apps/engine/dist/index.js')
  if (existsSync(built)) return commandFor(built)

  const source = join(root, 'apps/engine/src/index.ts')
  if (existsSync(source)) return commandFor(source)

  return undefined
}

function commandFor(entry: string): string[] {
  if (entry.endsWith('.ts')) {
    return [process.execPath, '--experimental-strip-types', '--no-warnings', entry]
  }
  return [process.execPath, entry]
}

function findRepositoryRoot(start: string): string | undefined {
  let directory = start
  for (;;) {
    if (existsSync(join(directory, 'apps/engine/package.json'))) return directory
    const parent = dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
}

function toState(report: StatusReport): PanelOrchestrationControl['state'] {
  if (report.state === 'stopped') return 'stopped'
  return report.state
}

function reportError(report: StatusReport): string | undefined {
  if (report.state === 'foreign') {
    return `${report.url} is being used by another service`
  }
  if (report.state === 'unresponsive') {
    return `The engine process at ${report.url} is not responding`
  }
  return undefined
}

/** Read the live service state without changing it. */
export async function readOrchestrationControl(
  desired: boolean,
  previousError?: string
): Promise<PanelOrchestrationControl> {
  const report = await collectStatus()
  const state = toState(report)
  const effective = state === 'local' || state === 'container' || state === 'external'
  const error = (effective ? undefined : reportError(report)) ?? previousError
  return {
    desired,
    effective,
    state,
    url: report.url,
    ...(report.pid !== null ? { pid: report.pid } : {}),
    ...(error ? { error } : {}),
  }
}

/**
 * Start a local service when nothing else is answering. A live local
 * supervisor owns the stack in packaged installs, so the hub asks it through
 * the shared mailbox instead of spawning a second engine. A checkout without
 * a supervisor keeps the direct detached-engine fallback.
 */
export async function startOrchestration(control?: LocalServiceControl): Promise<void> {
  const report = await collectStatus()
  if (report.state === 'local' || report.state === 'container' || report.state === 'external') {
    return
  }

  const containerized = isContainerized(control)
  if (containerized) {
    throw new PanelControlError(
      409,
      'orchestrator_container',
      'The engine is managed outside this installation on this host. Start it where it was installed.'
    )
  }

  const supervisor = liveControlTarget(control, containerized)
  if (supervisor) {
    await startThroughSupervisor(supervisor)
    return
  }

  await startFromCheckout(control)
}

/**
 * Stop only a local instance started from this data directory. Once health
 * drops the supervisor stops the hub runner too; the panel does not.
 */
export async function stopOrchestration(control?: LocalServiceControl): Promise<void> {
  const containerized = isContainerized(control)
  const supervisor = liveControlTarget(control, containerized)
  if (supervisor) {
    let result: ControlResult
    try {
      result = await controlServices(supervisor.paths, 'stop', ['engine'], {
        timeoutMs: CONTROL_TIMEOUT_MS,
        requestedBy: `hub ${process.pid}`,
      })
    } catch (cause) {
      const message = errorMessage(cause)
      if (isStackNotRunning(message)) {
        await stopFromCheckout()
        return
      }
      throw new PanelControlError(
        503,
        'orchestrator_stop_failed',
        message || 'The Clara supervisor could not stop the engine.'
      )
    }

    const engine = result.services.find((service) => service.name === 'engine')
    if (!result.ok || !engine || engine.error || engine.state !== 'stopped') {
      throw new PanelControlError(
        503,
        'orchestrator_stop_failed',
        controlFailure(result, 'The Clara supervisor could not stop the engine.')
      )
    }

    // A live supervisor that never owned the engine answers "already stopped"
    // even when a detached engine still answers on the port. Fall back to the
    // direct pid stop so those local instances are stopped too.
    if (engine.already) {
      const report = await collectStatus()
      if (report.state !== 'stopped') await stopFromCheckout()
    }
    return
  }

  await stopFromCheckout()
}

async function startThroughSupervisor(control: LocalServiceControl): Promise<void> {
  let result: ControlResult
  try {
    result = await controlServices(control.paths, 'start', ['engine'], {
      timeoutMs: CONTROL_TIMEOUT_MS,
      requestedBy: `hub ${process.pid}`,
    })
  } catch (cause) {
    const message = errorMessage(cause)
    if (isStackNotRunning(message)) {
      throw new PanelControlError(409, 'orchestrator_unavailable', message)
    }
    throw new PanelControlError(
      503,
      'orchestrator_unhealthy',
      message || 'The Clara supervisor could not start the engine.'
    )
  }

  const engine = result.services.find((service) => service.name === 'engine')
  if (!result.ok || !engine || engine.error || engine.state !== 'running') {
    throw new PanelControlError(
      503,
      'orchestrator_unhealthy',
      controlFailure(result, 'The Clara supervisor could not start the engine.')
    )
  }
}

async function startFromCheckout(control?: LocalServiceControl): Promise<void> {
  const env = control?.env ?? process.env
  const command = orchestrationCommand(env)
  if (!command) {
    throw new PanelControlError(
      503,
      'orchestrator_unavailable',
      'The hub cannot start the local engine from this installation. Run `clara services engine start` where the Clara stack is running.'
    )
  }

  // Match the workspace the hub runner serves, so a panel-started engine and
  // the runner beside it use the same project.
  const result = await startLocalService({
    command,
    env: { ...env, CLARA_ENGINE_WORKSPACE: runnerWorkspace(env) },
  })
  if (result.kind === 'started' || result.kind === 'already-running') return
  if (result.kind === 'unresponsive') {
    throw new PanelControlError(
      409,
      'orchestrator_unresponsive',
      `The engine process (pid ${result.pid}) is alive but not answering at ${baseURL()}`
    )
  }
  if (result.kind === 'foreign') {
    throw new PanelControlError(
      409,
      'orchestrator_port_busy',
      `Another service is already using ${baseURL()}`
    )
  }
  throw new PanelControlError(
    503,
    'orchestrator_unhealthy',
    `The engine did not become healthy at ${baseURL()}. Check \`clara services engine status\`.`
  )
}

async function stopFromCheckout(): Promise<void> {
  const result = await stopService()
  if (result.kind === 'stopped' || result.kind === 'already-stopped') return
  if (result.kind === 'container') {
    throw new PanelControlError(
      409,
      'orchestrator_container',
      'The engine is running outside this installation. Stop it where it was started.'
    )
  }
  if (result.kind === 'external') {
    throw new PanelControlError(
      409,
      'orchestrator_external',
      'The engine was started outside this data directory. Stop it where it was started.'
    )
  }
  if (result.kind === 'foreign') {
    throw new PanelControlError(
      409,
      'orchestrator_port_busy',
      `Another service is already using ${baseURL()}`
    )
  }
  if (result.kind === 'not-exited') {
    throw new PanelControlError(
      503,
      'orchestrator_stopping',
      `The engine process (pid ${result.pid}) did not exit after SIGTERM`
    )
  }
  if (result.kind === 'error') {
    throw new PanelControlError(503, 'orchestrator_stop_failed', result.message)
  }
  throw new PanelControlError(503, 'orchestrator_stop_failed', 'Could not stop the engine')
}

function liveControlTarget(
  control: LocalServiceControl | undefined,
  containerized: boolean
): LocalServiceControl | undefined {
  if (!control || containerized) return undefined
  const state = liveServicesState(control.paths.stateFile)
  if (!state || state.supervisor.state === 'stopping') return undefined
  return control
}

function isContainerized(control?: LocalServiceControl): boolean {
  if (control?.containerized !== undefined) return control.containerized
  const value = process.env.CLARA_SERVER_CONTAINER?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}

function isStackNotRunning(message: string): boolean {
  return (
    message === 'The Clara stack is not running.' ||
    message === 'The Clara stack stopped before it applied the request.'
  )
}

function controlFailure(result: ControlResult, fallback: string): string {
  const details = result.services
    .map((service) => service.error?.trim())
    .filter((error): error is string => Boolean(error))
    .join('; ')
  return details || fallback
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
