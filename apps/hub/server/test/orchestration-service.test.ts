import { homedir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startOrchestration, stopOrchestration } from '../src/orchestration/service.ts'

const control = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
}))

vi.mock('@clara/service-control', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@clara/service-control')>()
  return {
    ...actual,
    startLocalService: control.start,
    stopService: control.stop,
  }
})

describe('panel orchestration', () => {
  beforeEach(() => {
    control.start.mockReset()
    control.stop.mockReset()
    vi.stubEnv('CLARA_SERVER_CONTAINER', '')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('starts the engine in the workspace the hub runner serves', async () => {
    vi.stubEnv('CLARA_ORCHESTRATION_WORKSPACE', '')
    vi.stubEnv('CLARA_ENGINE_WORKSPACE', ' /srv/shared-project ')
    control.start.mockResolvedValue({ kind: 'started' })

    await startOrchestration()

    expect(control.start).toHaveBeenCalledTimes(1)
    expect(control.start).toHaveBeenCalledWith(
      expect.objectContaining({
        env: expect.objectContaining({ CLARA_ENGINE_WORKSPACE: '/srv/shared-project' }),
      })
    )
  })

  it('falls back to the home workspace when none is configured', async () => {
    vi.stubEnv('CLARA_ORCHESTRATION_WORKSPACE', '')
    vi.stubEnv('CLARA_ENGINE_WORKSPACE', '')
    control.start.mockResolvedValue({ kind: 'started' })

    await startOrchestration()

    expect(control.start).toHaveBeenCalledWith(
      expect.objectContaining({
        env: expect.objectContaining({ CLARA_ENGINE_WORKSPACE: homedir() }),
      })
    )
  })

  it('stops the engine through the service control', async () => {
    control.stop.mockResolvedValue({ kind: 'stopped', pid: 4242 })

    await stopOrchestration()

    expect(control.stop).toHaveBeenCalledTimes(1)
  })
})
