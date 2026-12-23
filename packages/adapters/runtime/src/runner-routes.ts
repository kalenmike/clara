import type { Hono } from 'hono'
import type { AdapterRunnerControl, AdapterRunnerStatus } from './runner-consumer.ts'

/** The device runner as one adapter sees it, served at `/harness/v1/runner`. */
export type AdapterRunnerReport = {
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
}

export function adapterRunnerReport(handle: AdapterRunnerHandle): AdapterRunnerReport {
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
export async function startAdapterRunner(handle: AdapterRunnerHandle): Promise<void> {
  handle.writeControl({ ...handle.readControl(), auto: true })
  await handle.reconcile()
}

/**
 * Drop this adapter's request for a runner. The child stops once no other
 * consumer on the machine still wants it.
 */
export async function stopAdapterRunner(handle: AdapterRunnerHandle): Promise<void> {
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
      return c.json(
        {
          error: {
            code: 'runner_failed',
            message: cause instanceof Error ? cause.message : String(cause),
          },
        },
        500
      )
    }
  })
}
