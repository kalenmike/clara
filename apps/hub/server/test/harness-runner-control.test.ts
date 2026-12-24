import { describe, expect, it } from 'vitest'
import type { HarnessRequestInput } from '@clara/harness-protocol'
import {
  readHarnessRunner,
  readHarnessRunnerDetails,
  readHarnessRunnerLogs,
  runHarnessRunnerAction,
  stopHarnessRunnerWorkspace,
  toRunnerStatus,
  type HarnessRunnerSource,
} from '../src/harness/runner-control.ts'
import { PanelControlError } from '../src/panel/controls.ts'
import { HarnessOfflineError, type HarnessConnection } from '../src/harness/types.ts'

function source(
  respond: (input: HarnessRequestInput) => Response | Promise<Response>,
  online = true
): HarnessRunnerSource & { requests: HarnessRequestInput[] } {
  const requests: HarnessRequestInput[] = []
  return {
    requests,
    list: () => [{ id: 'c1', harnessId: 'h1', online } as HarnessConnection],
    requestFor: async (_harnessId, input) => {
      requests.push(input)
      return respond(input)
    },
  }
}

describe('harness runner control', () => {
  it('maps a running adapter report', async () => {
    const harness = source(() =>
      Response.json({
        running: true,
        enabled: true,
        auto: true,
        pid: 42,
        startedAt: 1_000,
        workspaces: ['/work/app'],
        consumers: 2,
        owner: 'opencode',
      })
    )
    expect(await readHarnessRunner(harness, 'c1')).toEqual({
      state: 'running',
      enabled: true,
      auto: true,
      pid: 42,
      startedAt: 1_000,
      workspaces: ['/work/app'],
      consumers: 2,
      owner: 'opencode',
    })
    expect(harness.requests[0]).toMatchObject({ method: 'GET', path: '/runner' })
  })

  it('reads an enabled runner without a child as idle', () => {
    expect(toRunnerStatus({ running: false, enabled: true, workspaces: [] }).state).toBe('idle')
    expect(toRunnerStatus({ running: false, enabled: false, workspaces: [] }).state).toBe('stopped')
  })

  it('reports an old adapter as unsupported and an offline one as unavailable', async () => {
    const old = source(() => new Response('not found', { status: 404 }))
    expect((await readHarnessRunner(old, 'c1')).state).toBe('unsupported')

    const offline = source(() => Response.json({}), false)
    expect((await readHarnessRunner(offline, 'c1')).state).toBe('unavailable')
    expect(offline.requests).toHaveLength(0)

    const dropped = source(() => {
      throw new HarnessOfflineError()
    })
    expect((await readHarnessRunner(dropped, 'c1')).state).toBe('unavailable')
  })

  it('posts the action and rejects offline or unknown adapters', async () => {
    const harness = source(() => Response.json({ running: false, enabled: false, workspaces: [] }))
    expect((await runHarnessRunnerAction(harness, 'c1', 'stop')).state).toBe('stopped')
    expect(harness.requests[0]).toMatchObject({ method: 'POST', path: '/runner/stop' })

    await expect(
      runHarnessRunnerAction(
        source(() => Response.json({}), false),
        'c1',
        'start'
      )
    ).rejects.toMatchObject({ status: 409, code: 'harness_offline' })
    await expect(runHarnessRunnerAction(harness, 'missing', 'start')).rejects.toBeInstanceOf(
      PanelControlError
    )
  })

  const details = {
    machine: 'build-box',
    engine: { url: 'http://127.0.0.1:8789', reachable: true, error: null, route: 'proxy' },
    device: {
      managed: null,
      lock: null,
      consumers: [],
      desired: [{ path: '/work/app' }],
      disabled: [],
      log: '/data/runner.log',
    },
    runners: [],
  }

  it('reads details and logs, and drops fields outside the contract', async () => {
    const harness = source((input) =>
      input.path === '/runner/logs'
        ? Response.json({ path: '/data/runner.log', lines: ['up'], truncated: false })
        : Response.json({ ...details, engine: { ...details.engine, token: 'secret' } })
    )
    expect(await readHarnessRunnerDetails(harness, 'c1')).toEqual(details)
    expect(await readHarnessRunnerLogs(harness, 'c1', 50)).toMatchObject({ lines: ['up'] })
    expect(harness.requests).toMatchObject([
      { method: 'GET', path: '/runner/details' },
      { method: 'GET', path: '/runner/logs', search: '?tail=50' },
    ])
  })

  it('stops one workspace on its own path', async () => {
    const harness = source(() => Response.json(details))
    await stopHarnessRunnerWorkspace(harness, 'c1', '/work/app')
    expect(harness.requests).toMatchObject([
      { method: 'POST', path: '/runner/workspaces/stop', body: '{"workspace":"/work/app"}' },
    ])
  })

  it('names an old adapter and refuses a report it cannot read', async () => {
    const old = source(() => new Response('not found', { status: 404 }))
    await expect(readHarnessRunnerDetails(old, 'c1')).rejects.toMatchObject({
      status: 409,
      code: 'runner_unsupported',
    })
    await expect(stopHarnessRunnerWorkspace(old, 'c1', '/work/app')).rejects.toMatchObject({
      code: 'runner_unsupported',
    })
    const broken = source(() => Response.json({ machine: 1 }))
    await expect(readHarnessRunnerDetails(broken, 'c1')).rejects.toMatchObject({
      status: 502,
      code: 'runner_invalid',
    })
  })
})
