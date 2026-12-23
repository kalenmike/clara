import { describe, expect, it } from 'vitest'
import type { HarnessRequestInput } from '@clara/harness-protocol'
import {
  readHarnessRunner,
  runHarnessRunnerAction,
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
})
