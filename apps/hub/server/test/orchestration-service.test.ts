import { mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  readControlRequest,
  serviceControlPaths,
  writeControlResult,
  writeServicesState,
  type ControlRequest,
  type ControlResult,
  type ServiceControlPaths,
  type StatusReport,
} from '@clara/service-control'
import type { LocalServiceControl } from '../src/api/context.ts'
import { startOrchestration, stopOrchestration } from '../src/orchestration/service.ts'

const control = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  status: vi.fn(),
}))

vi.mock('@clara/service-control', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@clara/service-control')>()
  return {
    ...actual,
    startLocalService: control.start,
    stopService: control.stop,
    collectStatus: control.status,
  }
})

const roots: string[] = []

afterEach(() => {
  vi.unstubAllEnvs()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

beforeEach(() => {
  control.start.mockReset()
  control.stop.mockReset()
  control.status.mockReset()
  control.status.mockResolvedValue(statusReport('stopped'))
  vi.stubEnv('CLARA_SERVER_CONTAINER', '')
})

function tempDir(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-orchestration-'))
  roots.push(root)
  return root
}

function tempPaths(): ServiceControlPaths {
  const root = tempDir()
  return serviceControlPaths({
    configDir: join(root, 'config'),
    dataDir: join(root, 'data'),
  })
}

function statusReport(state: StatusReport['state'], pid: number | null = null): StatusReport {
  return {
    state,
    url: 'http://127.0.0.1:8789',
    pid,
    pidAlive: state === 'local' || state === 'unresponsive',
    stalePid: null,
    log: '/tmp/clara-engine.log',
  }
}

function liveControl(
  options: { state?: 'running' | 'stopping'; live?: boolean } = {}
): LocalServiceControl {
  const paths = tempPaths()
  if (options.live !== false) {
    writeServicesState(paths.stateFile, {
      schemaVersion: 1,
      supervisor: {
        pid: process.pid,
        startedAt: new Date().toISOString(),
        services: ['hub'],
        desired: ['hub'],
        state: options.state ?? 'running',
      },
      services: {
        hub: { pid: process.pid, state: 'running', port: 8792, restarts: 0 },
      },
      updatedAt: new Date().toISOString(),
    })
  }
  return {
    paths,
    env: {
      ...process.env,
      CLARA_CONFIG_DIR: paths.configDir,
      CLARA_DATA_DIR: paths.dataDir,
    },
    containerized: false,
  }
}

function controlResult(
  request: ControlRequest,
  service: ControlResult['services'][number],
  ok = true
): ControlResult {
  return {
    schemaVersion: 1,
    id: request.id,
    supervisorPid: process.pid,
    action: request.action,
    ok,
    services: [service],
    finishedAt: new Date().toISOString(),
  }
}

async function waitFor<T>(check: () => T | undefined, timeoutMs = 2_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = check()
    if (value !== undefined) return value
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('timed out waiting for condition')
}

describe('panel orchestration', () => {
  it('starts the engine through a live supervisor without spawning a checkout engine', async () => {
    const target = liveControl()
    control.start.mockResolvedValue({ kind: 'started' })

    const pending = startOrchestration(target)
    const request = await waitFor(() => readControlRequest(target.paths.controlRequestFile))
    expect(request).toMatchObject({
      action: 'start',
      services: ['engine'],
      requestedBy: `hub ${process.pid}`,
    })

    writeControlResult(
      target.paths.controlResultFile,
      controlResult(request, { name: 'engine', state: 'running', already: false })
    )
    await pending

    expect(control.start).not.toHaveBeenCalled()
  })

  it('does nothing when the engine is already answering', async () => {
    const target = liveControl()
    control.status.mockResolvedValue(statusReport('local', 4242))

    await startOrchestration(target)

    expect(control.start).not.toHaveBeenCalled()
    expect(readControlRequest(target.paths.controlRequestFile)).toBeUndefined()
  })

  it('keeps the container error when a containerized hub engine is not running', async () => {
    const target = { ...liveControl(), containerized: true }

    await expect(startOrchestration(target)).rejects.toMatchObject({
      status: 409,
      code: 'orchestrator_container',
    })
    expect(control.start).not.toHaveBeenCalled()
    expect(readControlRequest(target.paths.controlRequestFile)).toBeUndefined()
  })

  it('maps a live supervisor start failure to an unhealthy panel error', async () => {
    const target = liveControl()
    control.start.mockResolvedValue({ kind: 'started' })

    const pending = startOrchestration(target)
    const request = await waitFor(() => readControlRequest(target.paths.controlRequestFile))
    writeControlResult(
      target.paths.controlResultFile,
      controlResult(
        request,
        { name: 'engine', state: 'failed', already: false, error: 'engine did not become healthy' },
        false
      )
    )

    await expect(pending).rejects.toMatchObject({
      status: 503,
      code: 'orchestrator_unhealthy',
      message: 'engine did not become healthy',
    })
    expect(control.start).not.toHaveBeenCalled()
  })

  it('starts the engine in the workspace the hub runner serves without a supervisor', async () => {
    vi.stubEnv('CLARA_ORCHESTRATION_WORKSPACE', '')
    vi.stubEnv('CLARA_ENGINE_WORKSPACE', ' /srv/shared-project ')
    const target = liveControl({ live: false })
    control.start.mockResolvedValue({ kind: 'started' })

    await startOrchestration(target)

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
    const target = liveControl({ live: false })
    control.start.mockResolvedValue({ kind: 'started' })

    await startOrchestration(target)

    expect(control.start).toHaveBeenCalledWith(
      expect.objectContaining({
        env: expect.objectContaining({ CLARA_ENGINE_WORKSPACE: homedir() }),
      })
    )
  })

  it('asks a live supervisor to stop the engine', async () => {
    const target = liveControl()

    const pending = stopOrchestration(target)
    const request = await waitFor(() => readControlRequest(target.paths.controlRequestFile))
    expect(request).toMatchObject({
      action: 'stop',
      services: ['engine'],
      requestedBy: `hub ${process.pid}`,
    })

    writeControlResult(
      target.paths.controlResultFile,
      controlResult(request, { name: 'engine', state: 'stopped', already: false })
    )
    await pending

    expect(control.stop).not.toHaveBeenCalled()
  })

  it('falls back to the direct stop for a detached local engine the supervisor does not own', async () => {
    const target = liveControl()
    control.status.mockResolvedValue(statusReport('local', 4242))
    control.stop.mockResolvedValue({ kind: 'stopped', pid: 4242 })

    const pending = stopOrchestration(target)
    const request = await waitFor(() => readControlRequest(target.paths.controlRequestFile))
    writeControlResult(
      target.paths.controlResultFile,
      controlResult(request, { name: 'engine', state: 'stopped', already: true })
    )
    await pending

    expect(control.stop).toHaveBeenCalledTimes(1)
  })

  it('maps a live supervisor stop failure to a stop failed panel error', async () => {
    const target = liveControl()

    const pending = stopOrchestration(target)
    const request = await waitFor(() => readControlRequest(target.paths.controlRequestFile))
    writeControlResult(
      target.paths.controlResultFile,
      controlResult(
        request,
        { name: 'engine', state: 'failed', already: false, error: 'engine did not stop' },
        false
      )
    )

    await expect(pending).rejects.toMatchObject({
      status: 503,
      code: 'orchestrator_stop_failed',
      message: 'engine did not stop',
    })
    expect(control.stop).not.toHaveBeenCalled()
  })

  it('stops the engine directly when no live supervisor is available', async () => {
    const target = liveControl({ state: 'stopping' })
    control.stop.mockResolvedValue({ kind: 'stopped', pid: 4242 })

    await stopOrchestration(target)

    expect(control.stop).toHaveBeenCalledTimes(1)
  })
})
