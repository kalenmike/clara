import { isAbsolute } from 'node:path'
import type { Hono } from 'hono'
import {
  claraHarnessRunnerWorkspaceRequestSchema,
  type ClaraHarnessRunnerDetails,
  type ClaraRunnerLogsResponse,
} from '@clara/api-contract'
import type { AdapterRunnerControl, AdapterRunnerStatus } from './runner-consumer.ts'

/** The device runner as one adapter sees it, served at `/harness/v1/runner`. */
type AdapterRunnerReport = {
  /** True while the machine's runner child is alive. */
  running: boolean
  /** True while this adapter asks for a runner (automatic discovery or explicit workspaces). */
  enabled: boolean
  /** Follows live harness registrations on this machine. */
  auto: boolean
  pid?: number
  startedAt?: number
  /** Workspaces the device runner serves, merged across every consumer. */
  workspaces: string[]
  /** Live consumers on the machine: the hub and each adapter daemon. */
  consumers: number
  /** The adapter or service that holds the device lock. */
  owner?: string
  log: string
}

/** The part of `AdapterRunnerConsumer` the routes drive; a seam for tests. */
export type AdapterRunnerHandle = {
  status(): AdapterRunnerStatus
  managedStartedAt(): number | undefined
  readControl(): AdapterRunnerControl
  writeControl(control: AdapterRunnerControl): void
  reconcile(): Promise<void>
  stopIdle(): Promise<number | undefined>
  details(): ClaraHarnessRunnerDetails
  stopWorkspace(workspace: string): Promise<void>
  logs(tail: number): ClaraRunnerLogsResponse
}

const DEFAULT_LOG_LINES = 200
const MAX_LOG_LINES = 500

function adapterRunnerReport(handle: AdapterRunnerHandle): AdapterRunnerReport {
  const { control, device, log } = handle.status()
  const startedAt = device.childRunning ? handle.managedStartedAt() : undefined
  return {
    running: device.childRunning,
    enabled: control.auto || control.workspaces.length > 0,
    auto: control.auto,
    ...(device.childRunning && device.childPid !== undefined ? { pid: device.childPid } : {}),
    ...(startedAt !== undefined ? { startedAt } : {}),
    workspaces: device.workspaces.map((workspace) => workspace.path),
    consumers: device.consumers.length,
    ...(device.lock ? { owner: device.lock.adapter || device.lock.owner } : {}),
    log,
  }
}

/** Turn automatic discovery back on and publish this adapter's consumer. */
async function startAdapterRunner(handle: AdapterRunnerHandle): Promise<void> {
  handle.writeControl({ ...handle.readControl(), auto: true })
  await handle.reconcile()
}

/**
 * Drop this adapter's request for a runner. The child stops once no other
 * consumer on the machine still wants it.
 */
async function stopAdapterRunner(handle: AdapterRunnerHandle): Promise<void> {
  handle.writeControl({ ...handle.readControl(), auto: false, workspaces: [] })
  await handle.reconcile()
  await handle.stopIdle()
}

/** Register the device runner surface the hub forwards to the panel. */
export function registerAdapterRunnerRoutes(app: Hono, handle: AdapterRunnerHandle): void {
  app.get('/harness/v1/runner', (c) => {
    c.header('cache-control', 'no-store')
    return c.json(adapterRunnerReport(handle))
  })
  app.get('/harness/v1/runner/details', (c) => {
    c.header('cache-control', 'no-store')
    return c.json(handle.details())
  })
  app.get('/harness/v1/runner/logs', (c) => {
    c.header('cache-control', 'no-store')
    const tail = Number(c.req.query('tail') ?? DEFAULT_LOG_LINES)
    if (!Number.isInteger(tail) || tail < 1 || tail > MAX_LOG_LINES) {
      return c.json(
        {
          error: {
            code: 'invalid_request',
            message: `The tail must be between 1 and ${MAX_LOG_LINES}`,
          },
        },
        400
      )
    }
    return c.json(handle.logs(tail))
  })
  // A separate path on purpose: an adapter without it answers 404, where a body
  // on `/runner/stop` would be ignored and stop every workspace.
  app.post('/harness/v1/runner/workspaces/stop', async (c) => {
    const parsed = claraHarnessRunnerWorkspaceRequestSchema.safeParse(
      await c.req.json().catch(() => undefined)
    )
    if (!parsed.success || !isAbsolute(parsed.data.workspace)) {
      return c.json(
        { error: { code: 'invalid_request', message: 'Name one absolute workspace path' } },
        400
      )
    }
    try {
      await handle.stopWorkspace(parsed.data.workspace)
      return c.json(handle.details())
    } catch (cause) {
      return c.json(runnerFailure(cause), 500)
    }
  })
  app.post('/harness/v1/runner/:action', async (c) => {
    const action = c.req.param('action')
    if (action !== 'start' && action !== 'stop') {
      return c.json(
        { error: { code: 'invalid_request', message: 'The runner action must be start or stop' } },
        400
      )
    }
    try {
      if (action === 'start') await startAdapterRunner(handle)
      else await stopAdapterRunner(handle)
      return c.json(adapterRunnerReport(handle))
    } catch (cause) {
      return c.json(runnerFailure(cause), 500)
    }
  })
}

function runnerFailure(cause: unknown): { error: { code: string; message: string } } {
  return {
    error: {
      code: 'runner_failed',
      message: cause instanceof Error ? cause.message : String(cause),
    },
  }
}
