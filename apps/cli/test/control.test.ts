import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolvePaths, type ClaraPaths } from '../src/paths.ts'
import { controlServices } from '../src/service/control.ts'
import { waitFor } from '../src/service/probe.ts'
import { readControlRequest, writeControlResult, type ControlResult } from '../src/state/control.ts'
import { writeServicesState, type ServicesState } from '../src/state/services.ts'

let dir: string
let paths: ClaraPaths

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-control-'))
  paths = resolvePaths({
    CLARA_CONFIG_DIR: join(dir, 'config'),
    CLARA_DATA_DIR: join(dir, 'data'),
    XDG_CACHE_HOME: join(dir, 'cache'),
  })
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function liveStack(): void {
  const state: ServicesState = {
    schemaVersion: 1,
    supervisor: {
      pid: process.pid,
      startedAt: new Date().toISOString(),
      services: ['hub', 'web'],
    },
    services: {
      hub: { pid: process.pid, state: 'running', port: 1, restarts: 0 },
      web: { pid: process.pid, state: 'running', port: 1, restarts: 0 },
    },
    updatedAt: new Date().toISOString(),
  }
  writeServicesState(paths.stateFile, state)
}

function resultFor(id: string, action: 'start' | 'stop' | 'restart'): ControlResult {
  return {
    schemaVersion: 1,
    id,
    supervisorPid: process.pid,
    action,
    ok: true,
    services: [{ name: 'web', state: action === 'stop' ? 'stopped' : 'running', already: false }],
    finishedAt: new Date().toISOString(),
  }
}

describe('controlServices', () => {
  it('delivers a request and returns its matching result', async () => {
    liveStack()
    const pending = controlServices(paths, 'stop', ['web'], { timeoutMs: 5_000, pollMs: 20 })

    expect(
      await waitFor(() => readControlRequest(paths.controlRequestFile) !== undefined, 2_000, 10)
    ).toBe(true)
    const request = readControlRequest(paths.controlRequestFile)
    expect(request).toMatchObject({
      action: 'stop',
      services: ['web'],
      supervisorPid: process.pid,
    })

    const result = resultFor(request?.id ?? '', 'stop')
    writeControlResult(paths.controlResultFile, result)

    await expect(pending).resolves.toEqual(result)
  })

  it('ignores a result that belongs to another request', async () => {
    liveStack()
    const pending = controlServices(paths, 'start', ['web'], { timeoutMs: 300, pollMs: 20 })

    expect(
      await waitFor(() => readControlRequest(paths.controlRequestFile) !== undefined, 2_000, 10)
    ).toBe(true)
    writeControlResult(paths.controlResultFile, resultFor('another-request', 'start'))

    await expect(pending).rejects.toThrow('did not answer')
  })

  it('refuses to control a stack that is not running', async () => {
    await expect(controlServices(paths, 'start', ['web'])).rejects.toThrow('is not running')
  })

  it('serializes concurrent requests so one cannot overwrite another', async () => {
    liveStack()
    const first = controlServices(paths, 'start', ['web'], { timeoutMs: 5_000, pollMs: 10 })
    expect(
      await waitFor(() => readControlRequest(paths.controlRequestFile) !== undefined, 2_000, 10)
    ).toBe(true)
    const request1 = readControlRequest(paths.controlRequestFile)
    expect(request1?.id).toBeTruthy()

    const second = controlServices(paths, 'stop', ['web'], { timeoutMs: 5_000, pollMs: 10 })
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(readControlRequest(paths.controlRequestFile)?.id).toBe(request1?.id)

    writeControlResult(paths.controlResultFile, resultFor(request1?.id ?? '', 'start'))
    await expect(first).resolves.toMatchObject({ id: request1?.id, ok: true })

    expect(
      await waitFor(
        () => {
          const current = readControlRequest(paths.controlRequestFile)
          return current !== undefined && current.id !== request1?.id
        },
        2_000,
        10
      )
    ).toBe(true)
    const request2 = readControlRequest(paths.controlRequestFile)
    writeControlResult(paths.controlResultFile, resultFor(request2?.id ?? '', 'stop'))
    await expect(second).resolves.toMatchObject({ id: request2?.id, ok: true })
  })
})
