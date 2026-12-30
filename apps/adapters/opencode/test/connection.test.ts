import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import type { ChildProcess, spawn } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOpenCodeService, type OpenCodeServiceOptions } from '../src/connection.ts'
import type { OpenCodeBackendChange } from '../src/opencode.ts'
import { jsonResponse } from './fake-opencode.ts'

const SERVER_LINE = 'server listening on http://127.0.0.1:4567'
const LOCAL_SERVICE_URL = 'http://127.0.0.1:49374'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  pid: number | undefined
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  readonly killSignals: (NodeJS.Signals | undefined)[] = []

  kill(signal?: NodeJS.Signals): boolean {
    this.killSignals.push(signal)
    if (this.exitCode !== null) return true
    setImmediate(() => {
      this.exitCode = signal === 'SIGKILL' ? null : 0
      this.signalCode = signal ?? null
      this.emit('exit', this.exitCode, this.signalCode)
      this.stdout.end()
      this.stderr.end()
      this.emit('close', this.exitCode, this.signalCode)
    })
    return true
  }

  crash(code = 1): void {
    this.exitCode = code
    this.emit('exit', code, null)
    this.stdout.end()
    this.stderr.end()
    this.emit('close', code, null)
  }
}

type FakeSpawnOptions = {
  onSpawn?: (child: FakeChild, index: number, args: readonly string[]) => void
}

function fakeSpawn(lines: string[] = [SERVER_LINE], options: FakeSpawnOptions = {}) {
  const children: FakeChild[] = []
  const calls: { command: string; args: readonly string[]; env?: NodeJS.ProcessEnv }[] = []
  const spawnFn = ((
    command: string,
    args: readonly string[],
    spawnOptions?: { env?: NodeJS.ProcessEnv }
  ) => {
    const child = new FakeChild()
    const index = children.length
    child.pid = 1000 + index
    children.push(child)
    calls.push({
      command,
      args: [...args],
      ...(spawnOptions?.env ? { env: spawnOptions.env } : {}),
    })
    options.onSpawn?.(child, index, args)
    setImmediate(() => {
      if (args[0] === 'service') return
      for (const line of lines) child.stdout.write(`${line}\n`)
    })
    return child as unknown as ChildProcess
  }) as unknown as typeof spawn
  return { spawn: spawnFn, children, calls }
}

function serviceStateDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-opencode-state-'))
  tempDirs.push(dir)
  return dir
}

type ServiceRegistration = {
  url?: string
  password?: string
  pid?: number
  id?: string
  version?: string
}

function writeServiceRegistration(dir: string, input: ServiceRegistration = {}): void {
  mkdirSync(join(dir, 'opencode'), { recursive: true })
  writeFileSync(
    join(dir, 'opencode', 'service.json'),
    JSON.stringify({
      id: input.id ?? 'service-1',
      version: input.version ?? '2.5.1',
      url: input.url ?? LOCAL_SERVICE_URL,
      pid: input.pid ?? 5000,
      password: input.password ?? 'testpass',
    })
  )
}

function serviceStartSpawn(dir: string, registration: ServiceRegistration = {}) {
  return fakeSpawn([SERVER_LINE], {
    onSpawn: (child, _index, args) => {
      if (args[0] !== 'service') return
      setImmediate(() => {
        writeServiceRegistration(dir, registration)
        child.crash(0)
      })
    },
  })
}

function serviceFailureSpawn() {
  return fakeSpawn([SERVER_LINE], {
    onSpawn: (child, _index, args) => {
      if (args[0] !== 'service') return
      child.stderr.write('error: unknown command service\n')
      setImmediate(() => child.crash(1))
    },
  })
}

function managedFetch(version = '2.1.1', password = 'testpass') {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const headers = new Headers(init?.headers)
    const authorization = headers.get('authorization')
    const expected = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`
    if (authorization !== expected) {
      return jsonResponse({ _tag: 'UnauthorizedError', message: 'unauthorized' }, 401)
    }
    if (url.pathname === '/api/info') {
      return jsonResponse({ version, pid: 1, urls: [], paths: { tmp: '/tmp' } })
    }
    if (url.pathname === '/api/session/active') {
      return jsonResponse({ data: {} })
    }
    return jsonResponse({ message: 'not found' }, 404)
  })
}

function primaryUnreachable() {
  return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    throw new TypeError('fetch failed')
  })
}

function options(
  spawnFn: typeof spawn,
  fetch: typeof globalThis.fetch,
  overrides: Partial<OpenCodeServiceOptions> = {}
): OpenCodeServiceOptions {
  return {
    spawn: spawnFn,
    fetch,
    password: 'testpass',
    startupTimeoutMs: 2_000,
    restartDelayMs: 5_000,
    findBinary: () => '/fake/opencode',
    log: () => undefined,
    ...overrides,
  }
}

describe('OpenCodeService', () => {
  it('uses a reachable primary server without starting a local child', async () => {
    const fetch = vi.fn(async () =>
      jsonResponse({ version: '2.1.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
    )
    const { spawn, children, calls } = fakeSpawn()
    const logs: string[] = []
    const service = createOpenCodeService(
      { url: 'http://primary.test', username: 'opencode' },
      options(spawn, fetch, { log: (message) => logs.push(message) })
    )

    const probe = await service.probe(500)

    expect(probe).toMatchObject({ ok: true, version: '2.1.1' })
    expect(calls).toHaveLength(0)
    expect(children).toHaveLength(0)
    expect(logs).toEqual([
      'OpenCode connection: configured server http://primary.test (OpenCode 2.1.1)',
    ])
    expect(service.activeBackend).toEqual({ mode: 'configured', url: 'http://primary.test' })
    await service.close()
  })

  it('logs an experimental warning for an untested primary version', async () => {
    const fetch = vi.fn(async () =>
      jsonResponse({ version: '2.5.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
    )
    const { spawn } = fakeSpawn()
    const logs: string[] = []
    const service = createOpenCodeService(
      { url: 'http://primary.test' },
      options(spawn, fetch, { log: (message) => logs.push(message) })
    )

    const first = await service.probe(500)
    const second = await service.probe(500)

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    expect(logs).toEqual([
      'OpenCode connection: configured server http://primary.test (OpenCode 2.5.1)',
      'OpenCode 2.5.1 is experimental; this adapter was only tested on OpenCode 2.1.x.',
    ])
    await service.close()
  })

  it('logs connection selection at info, warnings at warn, and failures at error', async () => {
    const fetch = vi.fn(async () =>
      jsonResponse({ version: '2.5.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
    )
    const { spawn } = fakeSpawn()
    const entries: { message: string; level: string }[] = []
    const configured = createOpenCodeService(
      { url: 'http://primary.test' },
      options(spawn, fetch, {
        log: (message, level = 'info') => entries.push({ message, level }),
      })
    )

    expect((await configured.probe(500)).ok).toBe(true)
    expect(entries).toEqual([
      {
        message: 'OpenCode connection: configured server http://primary.test (OpenCode 2.5.1)',
        level: 'info',
      },
      {
        message: 'OpenCode 2.5.1 is experimental; this adapter was only tested on OpenCode 2.1.x.',
        level: 'warn',
      },
    ])
    await configured.close()

    entries.length = 0
    const primary = primaryUnreachable()
    const managed = managedFetch()
    const fallbackFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.hostname === 'primary.test') return primary(input, init)
      return managed(input, init)
    })
    const fallback = createOpenCodeService(
      { url: 'http://primary.test', opencodePath: '/fake/opencode' },
      options(fakeSpawn().spawn, fallbackFetch, {
        log: (message, level = 'info') => entries.push({ message, level }),
      })
    )
    expect((await fallback.probe(500)).ok).toBe(true)
    expect(entries).toHaveLength(1)
    expect(entries[0]?.level).toBe('warn')
    expect(entries[0]?.message).toContain('falling back from configured server')
    await fallback.close()

    entries.length = 0
    const state = serviceStateDir()
    const failing = fakeSpawn([])
    const service = createOpenCodeService(
      { opencodePath: '/fake/opencode' },
      options(failing.spawn, managedFetch(), {
        env: { XDG_STATE_HOME: state },
        startupTimeoutMs: 30,
        restartDelayMs: 5_000,
        log: (message, level = 'info') => entries.push({ message, level }),
      })
    )
    expect((await service.probe(200)).ok).toBe(false)
    expect(
      entries.some(
        (entry) => entry.level === 'error' && entry.message.includes('OpenCode did not start')
      )
    ).toBe(true)
    await service.close()
  })

  it('uses an existing local background service without starting a child', async () => {
    const state = serviceStateDir()
    writeServiceRegistration(state)
    const fetch = managedFetch()
    const { spawn, calls } = fakeSpawn()
    const logs: string[] = []
    const service = createOpenCodeService(
      { opencodePath: '/fake/opencode' },
      options(spawn, fetch, {
        env: { XDG_STATE_HOME: state },
        log: (message) => logs.push(message),
      })
    )

    const probe = await service.probe(500)

    expect(probe).toMatchObject({ ok: true, version: '2.1.1' })
    expect(calls).toHaveLength(0)
    expect(service.activeBackend).toEqual({
      mode: 'service',
      url: LOCAL_SERVICE_URL,
      pid: 5000,
    })
    expect(logs).toEqual([
      'OpenCode connection: local OpenCode service (pid 5000) at http://127.0.0.1:49374',
    ])
    await service.close()
  })

  it('starts the local background service when none is running', async () => {
    const state = serviceStateDir()
    const fetch = managedFetch()
    const { spawn, calls } = serviceStartSpawn(state)
    const logs: string[] = []
    const service = createOpenCodeService(
      { opencodePath: '/fake/opencode' },
      options(spawn, fetch, {
        env: { XDG_STATE_HOME: state },
        log: (message) => logs.push(message),
      })
    )

    const probe = await service.probe(500)

    expect(probe).toMatchObject({ ok: true, version: '2.1.1' })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.command).toBe('/fake/opencode')
    expect(calls[0]?.args).toEqual(['service', 'start'])
    expect(service.activeBackend).toEqual({
      mode: 'service',
      url: LOCAL_SERVICE_URL,
      pid: 5000,
    })
    expect(logs).toEqual([
      'OpenCode connection: local OpenCode service (pid 5000) at http://127.0.0.1:49374',
    ])
    expect((await service.probe(500)).ok).toBe(true)
    expect(calls).toHaveLength(1)
    await service.close()
  })

  it('follows replacement of the local service registration', async () => {
    const state = serviceStateDir()
    writeServiceRegistration(state, { pid: 5000 })
    const fetch = managedFetch()
    const { spawn, calls } = fakeSpawn()
    const logs: string[] = []
    const changes: OpenCodeBackendChange[] = []
    const service = createOpenCodeService(
      { url: LOCAL_SERVICE_URL, opencodePath: '/fake/opencode' },
      options(spawn, fetch, {
        env: { XDG_STATE_HOME: state },
        log: (message) => logs.push(message),
      })
    )
    service.onBackendChange((change) => changes.push(change))

    expect((await service.probe(500)).ok).toBe(true)
    writeServiceRegistration(state, { pid: 5010, id: 'service-2' })
    expect((await service.probe(500)).ok).toBe(true)

    expect(calls).toHaveLength(0)
    expect(service.activeBackend).toEqual({
      mode: 'service',
      url: LOCAL_SERVICE_URL,
      pid: 5010,
    })
    expect(changes.map((change) => change.current)).toEqual([
      { mode: 'service', url: LOCAL_SERVICE_URL, pid: 5000 },
      { mode: 'service', url: LOCAL_SERVICE_URL, pid: 5010 },
    ])
    expect(logs).toContain(
      'OpenCode connection: local OpenCode service (pid 5000) at http://127.0.0.1:49374'
    )
    expect(logs).toContain(
      'OpenCode connection: local OpenCode service restarted (pid 5010) at http://127.0.0.1:49374'
    )
    await service.close()
  })

  it('falls back to a local server when the primary is unreachable while it stays down', async () => {
    const primary = primaryUnreachable()
    const managed = managedFetch()
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.hostname === 'primary.test') return primary(input, init)
      return managed(input, init)
    })
    const { spawn, children, calls } = fakeSpawn()
    const logs: string[] = []
    const service = createOpenCodeService(
      { url: 'http://primary.test', opencodePath: '/fake/opencode' },
      options(spawn, fetch, { log: (message) => logs.push(message) })
    )

    const first = await service.probe(500)
    const second = await service.probe(500)

    expect(first).toMatchObject({ ok: true, version: '2.1.1' })
    expect(second.ok).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.command).toBe('/fake/opencode')
    expect(calls[0]?.args).toEqual(['serve', '--hostname', '127.0.0.1', '--port', '0'])
    expect(calls[0]?.env?.OPENCODE_SERVER_PASSWORD).toBe('testpass')
    expect(primary).toHaveBeenCalledTimes(2)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toContain('OpenCode server http://primary.test is unreachable (unreachable:')
    expect(logs[0]).toContain(
      'falling back from configured server http://primary.test to managed server (pid 1000) at http://127.0.0.1:4567.'
    )
    await service.close()
    expect(children[0]?.killSignals).toEqual(['SIGTERM'])
  })

  it('notifies once when falling back to a managed server and logs the managed backend', async () => {
    const primary = primaryUnreachable()
    const managed = managedFetch()
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.hostname === 'primary.test') return primary(input, init)
      return managed(input, init)
    })
    const { spawn } = fakeSpawn()
    const logs: string[] = []
    const changes: OpenCodeBackendChange[] = []
    const service = createOpenCodeService(
      { url: 'http://primary.test', opencodePath: '/fake/opencode' },
      options(spawn, fetch, { log: (message) => logs.push(message) })
    )
    const unsubscribe = service.onBackendChange((change) => changes.push(change))

    const first = await service.probe(500)
    const second = await service.probe(500)

    expect(first).toMatchObject({ ok: true, version: '2.1.1' })
    expect(second.ok).toBe(true)
    expect(changes).toEqual([
      {
        generation: 2,
        previous: { mode: 'configured', url: 'http://primary.test' },
        current: { mode: 'managed', url: 'http://127.0.0.1:4567', pid: 1000 },
      },
    ])
    expect(service.activeBackend).toEqual({
      mode: 'managed',
      url: 'http://127.0.0.1:4567',
      pid: 1000,
    })
    expect(logs).toEqual([
      'OpenCode server http://primary.test is unreachable (unreachable: Transport: fetch failed); ' +
        'falling back from configured server http://primary.test to managed server ' +
        '(pid 1000) at http://127.0.0.1:4567.',
    ])
    unsubscribe()
    await service.close()
  })

  it('recovers from a managed fallback when the configured server returns', async () => {
    let primaryUp = false
    const managed = managedFetch()
    const primary = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.hostname === 'primary.test') {
        if (!primaryUp) throw new TypeError('fetch failed')
        return jsonResponse({ version: '2.1.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
      }
      return managed(input, init)
    })
    const { spawn, children, calls } = fakeSpawn()
    const logs: string[] = []
    const changes: OpenCodeBackendChange[] = []
    const service = createOpenCodeService(
      { url: 'http://primary.test', opencodePath: '/fake/opencode' },
      options(spawn, primary, { log: (message) => logs.push(message) })
    )
    service.onBackendChange((change) => changes.push(change))

    expect((await service.probe(500)).ok).toBe(true)
    expect(service.activeBackend?.mode).toBe('managed')
    expect(children[0]?.killSignals).toEqual([])

    primaryUp = true
    expect((await service.probe(500)).ok).toBe(true)

    expect(calls).toHaveLength(1)
    expect(children[0]?.killSignals).toEqual(['SIGTERM'])
    expect(service.activeBackend).toEqual({ mode: 'configured', url: 'http://primary.test' })
    expect(changes).toHaveLength(2)
    expect(changes[1]).toMatchObject({
      previous: { mode: 'managed', url: 'http://127.0.0.1:4567', pid: 1000 },
      current: { mode: 'configured', url: 'http://primary.test' },
    })
    expect(logs).toContain(
      'OpenCode connection: reconnected to configured server http://primary.test (OpenCode 2.1.1)'
    )
    await service.close()
  })

  it('defers managed fallback recovery while a managed run is active', async () => {
    let primaryUp = false
    let activeSessions: Record<string, unknown> = { s1: { type: 'running' } }
    const managed = managedFetch()
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.hostname === 'primary.test') {
        if (!primaryUp) throw new TypeError('fetch failed')
        return jsonResponse({ version: '2.1.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
      }
      if (url.pathname === '/api/session/active') {
        return jsonResponse({ data: activeSessions })
      }
      return managed(input, init)
    })
    const { spawn, children } = fakeSpawn()
    const service = createOpenCodeService(
      { url: 'http://primary.test', opencodePath: '/fake/opencode' },
      options(spawn, fetch)
    )

    expect((await service.probe(500)).ok).toBe(true)
    primaryUp = true
    expect((await service.probe(500)).ok).toBe(true)
    expect(service.activeBackend?.mode).toBe('managed')
    expect(children[0]?.killSignals).toEqual([])

    activeSessions = {}
    expect((await service.probe(500)).ok).toBe(true)
    expect(service.activeBackend).toEqual({ mode: 'configured', url: 'http://primary.test' })
    expect(children[0]?.killSignals).toEqual(['SIGTERM'])
    await service.close()
  })

  it('falls back to a managed server when the local service cannot start and reattaches later', async () => {
    const state = serviceStateDir()
    const fetch = managedFetch()
    const { spawn, children, calls } = serviceFailureSpawn()
    const logs: string[] = []
    const changes: OpenCodeBackendChange[] = []
    const service = createOpenCodeService(
      { opencodePath: '/fake/opencode' },
      options(spawn, fetch, {
        env: { XDG_STATE_HOME: state },
        log: (message) => logs.push(message),
      })
    )
    service.onBackendChange((change) => changes.push(change))

    expect((await service.probe(500)).ok).toBe(true)
    expect(calls).toHaveLength(2)
    expect(calls[0]?.args).toEqual(['service', 'start'])
    expect(calls[1]?.args).toEqual(['serve', '--hostname', '127.0.0.1', '--port', '0'])
    expect(service.activeBackend).toEqual({
      mode: 'managed',
      url: 'http://127.0.0.1:4567',
      pid: 1001,
    })
    expect(changes).toHaveLength(1)
    expect(logs.some((line) => line.includes('OpenCode local service unavailable'))).toBe(true)

    writeServiceRegistration(state)
    expect((await service.probe(500)).ok).toBe(true)

    expect(service.activeBackend).toEqual({
      mode: 'service',
      url: LOCAL_SERVICE_URL,
      pid: 5000,
    })
    expect(changes).toHaveLength(2)
    expect(changes[1]).toMatchObject({
      previous: { mode: 'managed', url: 'http://127.0.0.1:4567', pid: 1001 },
      current: { mode: 'service', url: LOCAL_SERVICE_URL, pid: 5000 },
    })
    expect(children[1]?.killSignals).toEqual(['SIGTERM'])
    expect(logs).toContain(
      'OpenCode connection: reattached to local OpenCode service (pid 5000) at http://127.0.0.1:49374'
    )
    await service.close()
  })

  it('does not re-notify or re-log when routine probes keep the same backend', async () => {
    const fetch = vi.fn(async () =>
      jsonResponse({ version: '2.1.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
    )
    const { spawn } = fakeSpawn()
    const logs: string[] = []
    const changes: OpenCodeBackendChange[] = []
    const service = createOpenCodeService(
      { url: 'http://primary.test' },
      options(spawn, fetch, { log: (message) => logs.push(message) })
    )
    service.onBackendChange((change) => changes.push(change))

    expect((await service.probe(500)).ok).toBe(true)
    expect((await service.probe(500)).ok).toBe(true)
    expect((await service.probe(500)).ok).toBe(true)

    expect(changes).toEqual([])
    expect(logs).toEqual([
      'OpenCode connection: configured server http://primary.test (OpenCode 2.1.1)',
    ])
    await service.close()
  })

  it('ignores subscriber failures and stops notifying after unsubscribe', async () => {
    const state = serviceStateDir()
    writeServiceRegistration(state)
    const fetch = managedFetch()
    const { spawn } = fakeSpawn()
    const logs: string[] = []
    const changes: OpenCodeBackendChange[] = []
    const service = createOpenCodeService(
      { opencodePath: '/fake/opencode' },
      options(spawn, fetch, {
        env: { XDG_STATE_HOME: state },
        log: (message) => logs.push(message),
      })
    )
    service.onBackendChange(() => {
      throw new Error('listener exploded')
    })
    const unsubscribe = service.onBackendChange((change) => changes.push(change))

    expect((await service.probe(500)).ok).toBe(true)
    expect(changes).toHaveLength(1)
    expect(logs).toContain('OpenCode backend change listener failed: listener exploded')

    unsubscribe()
    await service.close()
  })

  it('uses a password printed by the local server when it differs from the env value', async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.hostname === 'primary.test') throw new TypeError('fetch failed')
      const headers = new Headers(init?.headers)
      const expected = `Basic ${Buffer.from('opencode:printed-pass').toString('base64')}`
      if (headers.get('authorization') !== expected) {
        return jsonResponse({ _tag: 'UnauthorizedError', message: 'unauthorized' }, 401)
      }
      return jsonResponse({ version: '2.1.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
    })
    const { spawn } = fakeSpawn([SERVER_LINE, 'server password printed-pass'])
    const logs: string[] = []
    const service = createOpenCodeService(
      { url: 'http://primary.test', opencodePath: '/fake/opencode' },
      options(spawn, fetch, { log: (message) => logs.push(message) })
    )

    const probe = await service.probe(500)

    expect(probe).toMatchObject({ ok: true, version: '2.1.1' })
    expect(logs.some((line) => line.includes('printed-pass'))).toBe(false)
    await service.close()
  })

  it('rejects a local server that prints the wrong password without leaking it', async () => {
    const managed = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.hostname === 'primary.test') throw new TypeError('fetch failed')
      const headers = new Headers(init?.headers)
      const expected = `Basic ${Buffer.from('opencode:expected-pass').toString('base64')}`
      if (headers.get('authorization') !== expected) {
        return jsonResponse({ _tag: 'UnauthorizedError', message: 'unauthorized' }, 401)
      }
      return jsonResponse({ version: '2.1.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
    })
    const { spawn } = fakeSpawn([SERVER_LINE, 'server password wrong-secret'])
    const logs: string[] = []
    const service = createOpenCodeService(
      { url: 'http://primary.test', opencodePath: '/fake/opencode' },
      options(spawn, managed, { log: (message) => logs.push(message) })
    )

    const probe = await service.probe(200)

    expect(probe.ok).toBe(false)
    expect(logs.join('\n')).not.toContain('wrong-secret')
    expect(logs.join('\n')).not.toContain('testpass')
    await service.close()
  })

  it('does not fall back on an authentication error', async () => {
    const fetch = vi.fn(async () =>
      jsonResponse({ _tag: 'UnauthorizedError', message: 'bad password' }, 401)
    )
    const { spawn, calls } = fakeSpawn()
    const logs: string[] = []
    const service = createOpenCodeService(
      { url: 'http://primary.test', opencodePath: '/fake/opencode' },
      options(spawn, fetch, { log: (message) => logs.push(message) })
    )

    const probe = await service.probe(500)

    expect(probe).toMatchObject({ ok: false, code: 'auth' })
    expect(calls).toHaveLength(0)
    expect(logs).toEqual([])
    await service.close()
  })

  it('does not start a local service on an authentication error from its registration', async () => {
    const state = serviceStateDir()
    writeServiceRegistration(state)
    const fetch = vi.fn(async () =>
      jsonResponse({ _tag: 'UnauthorizedError', message: 'bad password' }, 401)
    )
    const { spawn, calls } = fakeSpawn()
    const service = createOpenCodeService(
      { opencodePath: '/fake/opencode' },
      options(spawn, fetch, { env: { XDG_STATE_HOME: state } })
    )

    const probe = await service.probe(500)

    expect(probe).toMatchObject({ ok: false, code: 'auth' })
    expect(calls).toHaveLength(0)
    await service.close()
  })

  it('logs once when the primary is unreachable and no binary exists', async () => {
    const fetch = primaryUnreachable()
    const { spawn, calls } = fakeSpawn()
    const logs: string[] = []
    const service = createOpenCodeService(
      { url: 'http://primary.test' },
      options(spawn, fetch, {
        findBinary: () => undefined,
        log: (message) => logs.push(message),
      })
    )

    const first = await service.probe(500)
    const second = await service.probe(500)

    expect(first).toMatchObject({ ok: false, code: 'unreachable' })
    expect(second).toMatchObject({ ok: false, code: 'unreachable' })
    expect(calls).toHaveLength(0)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toContain('no OpenCode binary was found for a local fallback')
    await service.close()
  })

  it('does not start a managed server when probing with start disabled', async () => {
    const state = serviceStateDir()
    const fetch = managedFetch()
    const { spawn, calls } = fakeSpawn()
    const service = createOpenCodeService(
      { opencodePath: '/fake/opencode' },
      options(spawn, fetch, { env: { XDG_STATE_HOME: state } })
    )

    const probe = await service.probe(500, { start: false })

    expect(probe).toMatchObject({ ok: false, code: 'unreachable' })
    expect(calls).toHaveLength(0)
    await service.close()
  })

  it('logs and restarts a managed server after it exits', async () => {
    const state = serviceStateDir()
    const fetch = managedFetch()
    const { spawn, children, calls } = serviceFailureSpawn()
    const logs: string[] = []
    const changes: OpenCodeBackendChange[] = []
    const service = createOpenCodeService(
      { opencodePath: '/fake/opencode' },
      options(spawn, fetch, {
        env: { XDG_STATE_HOME: state },
        restartDelayMs: 10,
        log: (message) => logs.push(message),
      })
    )
    service.onBackendChange((change) => changes.push(change))

    await service.probe(500)
    expect(calls).toHaveLength(2)
    expect(changes).toEqual([
      {
        generation: 1,
        previous: undefined,
        current: { mode: 'managed', url: 'http://127.0.0.1:4567', pid: 1001 },
      },
    ])
    children[1]?.crash(1)
    await waitFor(() => calls.length === 3)
    expect(logs).toContain('Local OpenCode server exited (exit 1); restarting.')

    await waitFor(() => changes.length === 2)
    expect(changes[1]).toEqual({
      generation: 2,
      previous: { mode: 'managed', url: 'http://127.0.0.1:4567', pid: 1001 },
      current: { mode: 'managed', url: 'http://127.0.0.1:4567', pid: 1002 },
    })
    expect(logs).toContain(
      'OpenCode connection: managed server (pid 1001) at http://127.0.0.1:4567'
    )
    expect(logs).toContain(
      'OpenCode connection: managed server restarted (pid 1002) at http://127.0.0.1:4567'
    )
    expect(service.activeBackend).toEqual({
      mode: 'managed',
      url: 'http://127.0.0.1:4567',
      pid: 1002,
    })
    await service.close()
  })

  it('restarts a managed server when the timer fires before the wall-clock deadline', async () => {
    const state = serviceStateDir()
    const { spawn, children, calls } = serviceFailureSpawn()
    const service = createOpenCodeService(
      { opencodePath: '/fake/opencode' },
      options(spawn, managedFetch(), {
        env: { XDG_STATE_HOME: state },
        restartDelayMs: 10,
      })
    )
    await service.probe(500)

    // Node can fire a timer slightly early by the wall clock. A frozen clock
    // keeps the restart deadline in the future when the timer fires.
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    try {
      children[1]?.crash(1)
      await vi.waitFor(() => expect(calls).toHaveLength(3), { timeout: 2_000 })
    } finally {
      now.mockRestore()
      await service.close()
    }
  })

  it('surfaces an adapter error when a managed server is not running', async () => {
    const fetch = managedFetch()
    const { spawn } = fakeSpawn()
    const service = createOpenCodeService({ opencodePath: '/fake/opencode' }, options(spawn, fetch))

    expect(() => service.client).toThrow('OpenCode is not running')
    await service.close()
  })
})

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('Timed out waiting for condition')
}
