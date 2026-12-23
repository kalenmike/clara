import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import type { AdapterRunnerControl, AdapterRunnerStatus } from '../src/runner-consumer.ts'
import { registerAdapterRunnerRoutes, type AdapterRunnerHandle } from '../src/runner-routes.ts'

function fakeHandle(initial: { control: AdapterRunnerControl; running: boolean }) {
  let control = initial.control
  let running = initial.running
  const handle: AdapterRunnerHandle = {
    status: (): AdapterRunnerStatus => ({
      control,
      device: {
        owner: true,
        lock: {
          pid: 10,
          owner: 'adapter:opencode:10',
          adapter: 'opencode',
          startedAt: 1,
          heartbeatAt: 2,
        },
        ...(running ? { childPid: 42 } : {}),
        childRunning: running,
        consumers: [],
        workspaces: running ? [{ path: '/work/app' }] : [],
        disabled: [],
      },
      log: '/data/runner.log',
    }),
    managedStartedAt: () => 1_000,
    readControl: () => control,
    writeControl: vi.fn((next: AdapterRunnerControl) => {
      control = next
    }),
    reconcile: vi.fn(async () => {
      running = control.auto || control.workspaces.length > 0
    }),
    stopIdle: vi.fn(async () => undefined),
    details: () => ({
      machine: 'build-box',
      engine: { url: 'http://127.0.0.1:8789', reachable: true, error: null },
      device: {
        managed: null,
        lock: null,
        consumers: [],
        desired: [],
        disabled: [],
        log: '/data/runner.log',
      },
      runners: [],
    }),
    stopWorkspace: vi.fn(async () => undefined),
    logs: (tail) => ({ path: '/data/runner.log', lines: [`tail ${tail}`], truncated: false }),
  }
  const app = new Hono()
  registerAdapterRunnerRoutes(app, handle)
  return { app, handle }
}

describe('adapter runner routes', () => {
  it('reports the device runner as this adapter sees it', async () => {
    const { app } = fakeHandle({ control: { auto: true, workspaces: [] }, running: true })
    const response = await app.request('/harness/v1/runner')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      running: true,
      enabled: true,
      auto: true,
      pid: 42,
      startedAt: 1_000,
      workspaces: ['/work/app'],
      consumers: 0,
      owner: 'opencode',
      log: '/data/runner.log',
    })
  })

  it('stops by clearing the control and releasing an idle child', async () => {
    const { app, handle } = fakeHandle({
      control: { auto: true, workspaces: [{ path: '/work/app' }] },
      running: true,
    })
    const response = await app.request('/harness/v1/runner/stop', { method: 'POST' })
    expect(response.status).toBe(200)
    expect(handle.writeControl).toHaveBeenCalledWith({ auto: false, workspaces: [] })
    expect(handle.stopIdle).toHaveBeenCalledOnce()
    const body = (await response.json()) as { running: boolean; enabled: boolean }
    expect(body).toMatchObject({ running: false, enabled: false })
  })

  it('starts by turning automatic discovery back on', async () => {
    const { app, handle } = fakeHandle({ control: { auto: false, workspaces: [] }, running: false })
    const response = await app.request('/harness/v1/runner/start', { method: 'POST' })
    expect(response.status).toBe(200)
    expect(handle.writeControl).toHaveBeenCalledWith({ auto: true, workspaces: [] })
    expect(handle.reconcile).toHaveBeenCalledOnce()
    expect(await response.json()).toMatchObject({ running: true, enabled: true })
  })

  it('serves details and a bounded log tail on their own routes', async () => {
    const { app } = fakeHandle({ control: { auto: true, workspaces: [] }, running: true })
    const details = await app.request('/harness/v1/runner/details')
    expect(await details.json()).toMatchObject({ machine: 'build-box' })
    const logs = await app.request('/harness/v1/runner/logs?tail=5')
    expect(await logs.json()).toMatchObject({ lines: ['tail 5'] })
    for (const tail of ['0', '501', 'x']) {
      expect((await app.request(`/harness/v1/runner/logs?tail=${tail}`)).status).toBe(400)
    }
  })

  it('stops one workspace without touching the adapter control', async () => {
    const { app, handle } = fakeHandle({ control: { auto: true, workspaces: [] }, running: true })
    const stop = (body: unknown) =>
      app.request('/harness/v1/runner/workspaces/stop', {
        method: 'POST',
        body: JSON.stringify(body),
      })
    const response = await stop({ workspace: '/work/app' })
    expect(response.status).toBe(200)
    expect(handle.stopWorkspace).toHaveBeenCalledWith('/work/app')
    expect(handle.writeControl).not.toHaveBeenCalled()
    expect((await stop({ workspace: 'relative/app' })).status).toBe(400)
    expect((await stop({})).status).toBe(400)
    expect(handle.stopWorkspace).toHaveBeenCalledOnce()
  })

  it('rejects an unknown action', async () => {
    const { app } = fakeHandle({ control: { auto: true, workspaces: [] }, running: false })
    const response = await app.request('/harness/v1/runner/restart', { method: 'POST' })
    expect(response.status).toBe(400)
  })
})
