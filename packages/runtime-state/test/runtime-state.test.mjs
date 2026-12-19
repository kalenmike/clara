import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  acquireRuntimeLock,
  clearClientStatusHandoff,
  clearDeadRuntimeState,
  clearPanelBackendHandoff,
  clearPanelRegistration,
  clientStatusFile,
  clientStatusPath,
  isRuntimeLive,
  liveClientStatusHandoff,
  livePanelBackendHandoff,
  livePanelRegistration,
  panelBackendFile,
  panelBackendPath,
  panelRegistrationFile,
  panelRegistrationPath,
  readClientStatusHandoff,
  readPanelBackendHandoff,
  readPanelRegistration,
  readRuntimeState,
  runtimeFile,
  stopRuntimeState,
  writeClientStatusHandoff,
  writePanelBackendHandoff,
  writePanelRegistration,
  writeRuntimeState,
} from '../src/index.mjs'

const dirs = []

function tempFile() {
  const dir = mkdtempSync(join(tmpdir(), 'clara-runtime-'))
  dirs.push(dir)
  return join(dir, 'runtime.json')
}

function state(patch = {}) {
  const now = new Date().toISOString()
  return {
    schema: 1,
    state: 'running',
    pid: process.pid,
    startedAt: now,
    updatedAt: now,
    version: '0.1.0',
    mode: 'local',
    configDir: '/tmp/config',
    dataDir: '/tmp/data',
    local: {
      host: '127.0.0.1',
      port: 54321,
      url: 'http://127.0.0.1:54321/',
      wsUrl: 'ws://127.0.0.1:54321/ws',
    },
    panel: { host: '127.0.0.1', port: 54322, url: 'http://127.0.0.1:54322/' },
    ...patch,
  }
}

function deadPid() {
  for (let pid = 900_000; pid < 901_000; pid += 1) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      if (error?.code === 'ESRCH') return pid
    }
  }
  throw new Error('could not find a free pid')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  delete process.env.CLARA_RUNTIME_FILE
})

describe('panel handoff and registration', () => {
  it('resolves panel files under the data directory with overrides', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-panel-state-'))
    dirs.push(dir)
    expect(panelBackendPath(dir)).toBe(join(dir, 'panel-backend.json'))
    expect(panelRegistrationPath(dir)).toBe(join(dir, 'panel.json'))
    expect(panelBackendFile({ CLARA_DATA_DIR: dir })).toBe(panelBackendPath(dir))
    expect(panelRegistrationFile({ CLARA_DATA_DIR: dir })).toBe(panelRegistrationPath(dir))
    expect(panelBackendFile({ CLARA_PANEL_BACKEND_FILE: '/tmp/custom.json' })).toBe(
      '/tmp/custom.json'
    )
    expect(panelRegistrationFile({ CLARA_PANEL_REGISTRATION_FILE: '/tmp/reg.json' })).toBe(
      '/tmp/reg.json'
    )
  })

  it('writes a private backend handoff and clears a stale one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-panel-state-'))
    dirs.push(dir)
    const file = join(dir, 'panel-backend.json')
    const startedAt = new Date().toISOString()
    writePanelBackendHandoff(
      {
        schema: 1,
        pid: process.pid,
        host: '127.0.0.1',
        port: 8792,
        url: 'http://127.0.0.1:8792/',
        token: 'launch-token',
        startedAt,
        version: '1.0.0',
      },
      file
    )

    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readPanelBackendHandoff(file)).toMatchObject({
      pid: process.pid,
      port: 8792,
      token: 'launch-token',
    })
    expect(livePanelBackendHandoff(file)?.port).toBe(8792)

    clearPanelBackendHandoff(process.pid + 1, file)
    expect(existsSync(file)).toBe(true)
    clearPanelBackendHandoff(process.pid, file)
    expect(existsSync(file)).toBe(false)

    writePanelBackendHandoff(
      {
        schema: 1,
        pid: deadPid(),
        host: '127.0.0.1',
        port: 8792,
        url: 'http://127.0.0.1:8792/',
        token: 'stale-token',
        startedAt,
        version: '1.0.0',
      },
      file
    )
    expect(livePanelBackendHandoff(file)).toBeUndefined()
    expect(existsSync(file)).toBe(false)
  })

  it('reads, expires, and clears panel registration by pid', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-panel-state-'))
    dirs.push(dir)
    const file = join(dir, 'panel.json')
    const startedAt = new Date().toISOString()
    const registration = {
      schema: 1,
      pid: process.pid,
      host: '127.0.0.1',
      port: 8790,
      url: 'http://127.0.0.1:8790/',
      startedAt,
      version: '1.0.0',
    }
    writePanelRegistration(registration, file)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readPanelRegistration(file)).toEqual(registration)
    expect(livePanelRegistration(file)).toEqual(registration)

    clearPanelRegistration(process.pid + 1, file)
    expect(existsSync(file)).toBe(true)

    writePanelRegistration({ ...registration, pid: deadPid() }, file)
    expect(livePanelRegistration(file)).toBeUndefined()
    expect(existsSync(file)).toBe(false)

    clearPanelRegistration(undefined, file)
    expect(existsSync(file)).toBe(false)
  })
})

describe('runtime state', () => {
  it('honors CLARA_RUNTIME_FILE', () => {
    process.env.CLARA_RUNTIME_FILE = '/tmp/clara/custom.json'
    expect(runtimeFile()).toBe('/tmp/clara/custom.json')
  })

  it('writes and reads a running state', () => {
    const file = tempFile()
    writeRuntimeState(state(), file)
    const value = readRuntimeState(file)
    expect(value?.state).toBe('running')
    expect(value?.local?.wsUrl).toBe('ws://127.0.0.1:54321/ws')
    expect(isRuntimeLive(value)).toBe(true)
  })

  it('rejects malformed ports', () => {
    const file = tempFile()
    writeRuntimeState(state(), file)
    const raw = JSON.parse(JSON.stringify(state()))
    raw.panel.port = 0
    writeFileSync(file, JSON.stringify(raw))
    expect(readRuntimeState(file)).toBeUndefined()
  })

  it('keeps the ports as a hint after shutdown', () => {
    const file = tempFile()
    writeRuntimeState(state(), file)
    stopRuntimeState(file)
    const value = readRuntimeState(file)
    expect(value?.state).toBe('stopped')
    expect(value?.panel?.port).toBe(54322)
    expect(isRuntimeLive(value)).toBe(false)
  })

  it('keeps the running state when the stopped pid does not match', () => {
    const file = tempFile()
    writeRuntimeState(state(), file)

    stopRuntimeState(file, process.pid + 1)

    expect(readRuntimeState(file)?.state).toBe('running')
  })

  it('marks a dead runtime stopped but leaves a live one running', () => {
    const dead = tempFile()
    writeRuntimeState(state({ pid: deadPid() }), dead)
    clearDeadRuntimeState(dead)
    expect(readRuntimeState(dead)?.state).toBe('stopped')

    const live = tempFile()
    writeRuntimeState(state(), live)
    clearDeadRuntimeState(live)
    expect(readRuntimeState(live)?.state).toBe('running')
  })

  it('serializes hub startup with a lock and replaces a stale lock', () => {
    const file = tempFile()
    const first = acquireRuntimeLock(file)
    expect(first.acquired).toBe(true)
    const second = acquireRuntimeLock(file)
    expect(second.acquired).toBe(false)
    expect(second.pid).toBe(process.pid)
    if (first.acquired) first.release()

    const lock = `${file}.lock`
    mkdirSync(lock, { recursive: true })
    writeFileSync(join(lock, 'pid'), '999999\n')
    const third = acquireRuntimeLock(file)
    expect(third.acquired).toBe(true)
    if (third.acquired) third.release()
  })
})

describe('client status handoff', () => {
  it('resolves under the data directory and honors its override', () => {
    expect(clientStatusPath('/tmp/data')).toBe('/tmp/data/client-status.json')
    expect(clientStatusFile({ CLARA_DATA_DIR: '/tmp/data' })).toBe('/tmp/data/client-status.json')
    expect(clientStatusFile({ CLARA_CLIENT_STATUS_FILE: '/tmp/status.json' })).toBe(
      '/tmp/status.json'
    )
  })

  it('writes a private handoff, validates its token, and clears stale ownership', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clara-client-status-'))
    dirs.push(dir)
    const file = join(dir, 'client-status.json')
    writeClientStatusHandoff(
      {
        schema: 1,
        pid: process.pid,
        host: '127.0.0.1',
        port: 54323,
        url: 'http://127.0.0.1:54323/',
        token: 'status-token',
        startedAt: new Date().toISOString(),
      },
      file
    )

    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readClientStatusHandoff(file)).toMatchObject({
      pid: process.pid,
      port: 54323,
      token: 'status-token',
    })
    expect(liveClientStatusHandoff(file)?.port).toBe(54323)

    clearClientStatusHandoff(process.pid + 1, file)
    expect(existsSync(file)).toBe(true)
    clearClientStatusHandoff(process.pid, file)
    expect(existsSync(file)).toBe(false)

    writeClientStatusHandoff(
      {
        schema: 1,
        pid: deadPid(),
        host: '127.0.0.1',
        port: 54323,
        url: 'http://127.0.0.1:54323/',
        token: 'stale-token',
        startedAt: new Date().toISOString(),
      },
      file
    )
    expect(liveClientStatusHandoff(file)).toBeUndefined()
    expect(existsSync(file)).toBe(false)
  })
})
