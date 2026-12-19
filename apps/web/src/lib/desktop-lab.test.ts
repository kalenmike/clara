import { describe, expect, it, vi } from 'vitest'
import type { LabServiceStatus } from '@clara/api-contract'
import {
  labEngineReachable,
  labServiceView,
  readableLabError,
  runLabServiceAction,
} from './desktop-lab'

function makeStatus(overrides: Partial<LabServiceStatus> = {}): LabServiceStatus {
  return {
    state: 'stopped',
    controllable: true,
    ...overrides,
  }
}

describe('labEngineReachable', () => {
  it('requires the hub to report orchestration reachable', () => {
    expect(labEngineReachable({ agent: { orchestration: true } })).toBe(true)
    expect(labEngineReachable({ agent: { orchestration: false } })).toBe(false)
    expect(labEngineReachable({ agent: {} })).toBe(false)
    expect(labEngineReachable(null)).toBe(false)
  })
})

describe('readableLabError', () => {
  it('unwraps a raw JSON error envelope', () => {
    expect(readableLabError(new Error('{"error":{"message":"token mismatch"}}'))).toBe(
      'token mismatch'
    )
    expect(readableLabError('{"error":{"message":"remote lab failed"}}')).toBe('remote lab failed')
    expect(readableLabError({ error: { message: 'bad credentials' } })).toBe('bad credentials')
  })

  it('keeps an ordinary error message readable', () => {
    expect(readableLabError(new Error('socket closed'))).toBe('socket closed')
    expect(readableLabError('offline')).toBe('offline')
    expect(readableLabError({ message: 'request failed' })).toBe('request failed')
  })

  it('falls back instead of printing an unusable JSON envelope', () => {
    expect(readableLabError('{"error":{"code":"nope"}}')).toBe('Unknown error')
    expect(readableLabError('{"error":{"message":"token mismatch"}}', 'Lab failed')).toBe(
      'token mismatch'
    )
    expect(readableLabError('{not json', 'Lab failed')).toBe('Lab failed')
    expect(readableLabError(null, 'Lab failed')).toBe('Lab failed')
  })
})

describe('labServiceView', () => {
  it('shows the desktop-only state outside desktop', () => {
    expect(
      labServiceView({
        desktop: false,
        engineReachable: true,
        status: makeStatus({ state: 'running' }),
      })
    ).toEqual({ kind: 'desktop-only' })
  })

  it('shows the engine-off state before reading a lab error', () => {
    expect(
      labServiceView({
        desktop: true,
        engineReachable: false,
        status: makeStatus({ state: 'error', error: 'lab unreachable' }),
      })
    ).toEqual({ kind: 'engine-off' })
  })

  it('starts in loading until the service status arrives', () => {
    expect(labServiceView({ desktop: true, engineReachable: true, status: null })).toEqual({
      kind: 'loading',
    })
  })

  it('offers Start Lab for a controllable stopped service', () => {
    expect(
      labServiceView({
        desktop: true,
        engineReachable: true,
        status: makeStatus({ state: 'stopped' }),
      })
    ).toMatchObject({
      kind: 'notice',
      title: 'Clara Lab is stopped',
      action: { kind: 'start', label: 'Start Lab' },
    })
  })

  it('shows the start command when the stopped service is not controllable', () => {
    const view = labServiceView({
      desktop: true,
      engineReachable: true,
      status: makeStatus({ state: 'stopped', controllable: false }),
    })
    expect(view).toMatchObject({
      kind: 'notice',
      title: 'Clara Lab is stopped',
      command: 'clara services lab start',
    })
    expect(view).not.toHaveProperty('action')
  })

  it('mounts the lab only when running without an error', () => {
    expect(
      labServiceView({
        desktop: true,
        engineReachable: true,
        status: makeStatus({
          state: 'running',
          health: { ok: true, connected: true, tokenPresent: true },
        }),
      })
    ).toEqual({ kind: 'ready' })
  })

  it('offers Restart Lab when running but unhealthy', () => {
    const view = labServiceView({
      desktop: true,
      engineReachable: true,
      status: makeStatus({
        state: 'running',
        health: { ok: true, connected: false },
      }),
    })
    expect(view).toMatchObject({
      kind: 'notice',
      title: expect.stringContaining('Clara Lab is running, but'),
      description: 'Clara Lab is not connected to the engine.',
      action: { kind: 'restart', label: 'Restart Lab' },
    })
  })

  it('uses a health lastError and unwraps a JSON error envelope', () => {
    const view = labServiceView({
      desktop: true,
      engineReachable: true,
      status: makeStatus({
        state: 'running',
        health: { ok: true, lastError: '{"error":{"message":"token mismatch"}}' },
      }),
    })
    expect(view).toMatchObject({
      kind: 'notice',
      description: 'token mismatch',
      action: { kind: 'restart', label: 'Restart Lab' },
    })
  })

  it('shows the restart command when running unhealthy and not controllable', () => {
    const view = labServiceView({
      desktop: true,
      engineReachable: true,
      status: makeStatus({
        state: 'running',
        controllable: false,
        health: { ok: true, connected: false },
      }),
    })
    expect(view).toMatchObject({
      kind: 'notice',
      command: 'clara services lab restart',
    })
    expect(view).not.toHaveProperty('action')
  })

  it('explains a disabled hub lab bridge without a start button', () => {
    const view = labServiceView({
      desktop: true,
      engineReachable: true,
      status: makeStatus({ state: 'disabled', controllable: false }),
    })
    expect(view).toMatchObject({
      kind: 'notice',
      title: 'Clara Lab is disabled',
      description: expect.stringContaining('CLARA_LAB_URL'),
    })
    expect(view).not.toHaveProperty('action')
    expect(view).not.toHaveProperty('command')
  })

  it('explains an unreachable remote lab with a command hint and no button', () => {
    const view = labServiceView({
      desktop: true,
      engineReachable: true,
      status: makeStatus({
        state: 'unreachable',
        controllable: true,
        error: 'connect ECONNREFUSED',
      }),
    })
    expect(view).toMatchObject({
      kind: 'notice',
      title: 'Clara Lab cannot be reached',
      description: expect.stringContaining('connect ECONNREFUSED'),
      command: 'clara services lab start',
    })
    expect(view).not.toHaveProperty('action')
  })

  it('offers Restart Lab for unauthorized and error states', () => {
    for (const state of ['unauthorized', 'error'] as const) {
      const view = labServiceView({
        desktop: true,
        engineReachable: true,
        status: makeStatus({
          state,
          error: '{"error":{"message":"token mismatch"}}',
        }),
      })
      expect(view).toMatchObject({
        kind: 'notice',
        description: 'token mismatch',
        action: { kind: 'restart', label: 'Restart Lab' },
      })
    }
  })
})

describe('runLabServiceAction', () => {
  it('calls the matching client lab service action', async () => {
    const startResult = makeStatus({ state: 'running' })
    const restartResult = makeStatus({ state: 'running' })
    const service = vi.fn(async () => makeStatus())
    const startService = vi.fn(async () => startResult)
    const restartService = vi.fn(async () => restartResult)
    const client = { lab: { service, startService, restartService } }

    await expect(runLabServiceAction(client, 'start')).resolves.toBe(startResult)
    await expect(runLabServiceAction(client, 'restart')).resolves.toBe(restartResult)
    expect(startService).toHaveBeenCalledTimes(1)
    expect(restartService).toHaveBeenCalledTimes(1)
    expect(service).not.toHaveBeenCalled()
  })
})
