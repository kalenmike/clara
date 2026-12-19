import type { LabServiceStatus } from '@clara/api-contract'
import { controlServices, setServiceIntent } from '@clara/service-control'
import { ApiRequestError, type ApiDependencies } from '../api/context.ts'
import { labControlTarget, readLabServiceStatus } from './status.ts'

const CONTROL_TIMEOUT_MS = 90_000
const POST_CONTROL_PROBE_MS = 2_000
const POST_CONTROL_PROBE_POLL_MS = 100

export async function startLabService(deps: ApiDependencies): Promise<LabServiceStatus> {
  return applyLabControl(deps, 'start')
}

export async function restartLabService(deps: ApiDependencies): Promise<LabServiceStatus> {
  return applyLabControl(deps, 'restart')
}

async function applyLabControl(
  deps: ApiDependencies,
  action: 'start' | 'restart'
): Promise<LabServiceStatus> {
  const target = labControlTarget(deps.lab?.(), deps.labService?.())
  if (!target) {
    throw new ApiRequestError(
      409,
      'lab_control_unavailable',
      action === 'start'
        ? 'The hub cannot start the local Clara Lab service. Run `clara services lab start` where the Clara stack is running.'
        : 'The hub cannot restart the local Clara Lab service. Run `clara services lab restart` where the Clara stack is running.'
    )
  }

  try {
    // Match scoped `clara services lab start|restart`: persist the desired choice
    // so the service stays enabled at boot, without touching other intents.
    setServiceIntent({ configDir: target.paths.configDir }, 'lab', true, target.env ?? process.env)
  } catch (cause) {
    deps.log('could not save the Clara Lab service setting', cause)
    throw new ApiRequestError(
      503,
      'lab_control_failed',
      'The hub could not save the Clara Lab service setting.'
    )
  }

  let result
  try {
    result = await controlServices(target.paths, action, ['lab'], {
      timeoutMs: CONTROL_TIMEOUT_MS,
      requestedBy: `hub ${process.pid}`,
    })
  } catch (cause) {
    deps.log(`Clara Lab service ${action} control failed`, cause)
    const message = cause instanceof Error ? cause.message : String(cause)
    if (message === 'The Clara stack is not running.') {
      throw new ApiRequestError(409, 'lab_control_unavailable', message)
    }
    throw new ApiRequestError(
      503,
      'lab_control_failed',
      message || `The Clara supervisor could not ${action} the Clara Lab service.`
    )
  }

  if (!result.ok) {
    const details = result.services
      .map((service) => service.error?.trim())
      .filter((error): error is string => Boolean(error))
      .join('; ')
    throw new ApiRequestError(
      503,
      'lab_control_failed',
      details || `The Clara supervisor could not ${action} the Clara Lab service.`
    )
  }

  // The supervisor returns only after the Lab becomes healthy, but a restart can
  // briefly refuse connections on the way back up.
  return await readFreshStatus(deps)
}

async function readFreshStatus(deps: ApiDependencies): Promise<LabServiceStatus> {
  let status = await readLabServiceStatus(deps)
  if (status.state === 'running') return status
  const deadline = Date.now() + POST_CONTROL_PROBE_MS
  while (Date.now() < deadline) {
    await sleep(POST_CONTROL_PROBE_POLL_MS)
    status = await readLabServiceStatus(deps)
    if (status.state === 'running') return status
  }
  return status
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
