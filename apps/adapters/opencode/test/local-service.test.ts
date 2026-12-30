import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import type { ChildProcess } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createLocalServiceGateway,
  ensureLocalService,
  probeLocalService,
  readLocalServiceRegistration,
} from '../src/local-service.ts'
import { createFakeFetch, jsonResponse } from './fake-opencode.ts'

class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  pid = 4321
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  readonly killSignals: (NodeJS.Signals | undefined)[] = []

  unref(): void {}

  kill(signal?: NodeJS.Signals): boolean {
    this.killSignals.push(signal)
    if (this.exitCode !== null) return true
    this.exitCode = null
    this.signalCode = signal ?? null
    this.emit('exit', null, this.signalCode)
    return true
  }

  exit(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.exitCode = code
    this.signalCode = signal
    this.emit('exit', code, signal)
    this.stdout.end()
    this.stderr.end()
  }
}

type SpawnOptions = {
  env?: NodeJS.ProcessEnv
  stdio?: unknown
  windowsHide?: boolean
}

type SpawnCall = {
  command: string
  args: string[]
  options: SpawnOptions | undefined
}

function fakeSpawn(onSpawn?: (child: FakeChild, index: number) => void) {
  const children: FakeChild[] = []
  const calls: SpawnCall[] = []
  const spawnFn = ((command: string, args: readonly string[], options?: SpawnOptions) => {
    const child = new FakeChild()
    const index = children.length
    children.push(child)
    calls.push({
      command,
      args: [...args],
      options,
    })
    onSpawn?.(child, index)
    return child as unknown as ChildProcess
  }) as unknown as typeof spawn
  return { spawn: spawnFn, children, calls }
}

const tempDirs: string[] = []

function tempStateHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-opencode-service-'))
  tempDirs.push(dir)
  return dir
}

function writeServiceFile(stateHome: string, value: unknown): void {
  const dir = join(stateHome, 'opencode')
  mkdirSync(dir, { recursive: true })
  const body = typeof value === 'string' ? value : JSON.stringify(value)
  writeFileSync(join(dir, 'service.json'), body)
}

function serviceFetch(password: string, version = '2.5.1') {
  return createFakeFetch((request) => {
    const expected = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`
    if (request.headers.get('authorization') !== expected) {
      return jsonResponse({ _tag: 'UnauthorizedError', message: 'unauthorized' }, 401)
    }
    if (request.url.pathname === '/api/info') {
      return jsonResponse({ version, pid: 42, urls: [], paths: { tmp: '/tmp' } })
    }
    return jsonResponse({ message: 'not found' }, 404)
  })
}

describe('OpenCode local service registration', () => {
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reads valid registrations and ignores missing or invalid files', () => {
    const stateHome = tempStateHome()
    const env = { XDG_STATE_HOME: stateHome }

    expect(readLocalServiceRegistration(env)).toBeUndefined()

    writeServiceFile(stateHome, {
      url: 'http://127.0.0.1:4096',
      password: 'secret',
      pid: 42,
      id: 'service-id',
      version: '2.5.1',
    })
    expect(readLocalServiceRegistration(env)).toEqual({
      url: 'http://127.0.0.1:4096',
      password: 'secret',
      pid: 42,
      id: 'service-id',
      version: '2.5.1',
    })

    writeServiceFile(stateHome, '{')
    expect(readLocalServiceRegistration(env)).toBeUndefined()

    writeServiceFile(stateHome, { password: 'secret' })
    expect(readLocalServiceRegistration(env)).toBeUndefined()

    writeServiceFile(stateHome, { url: '   ' })
    expect(readLocalServiceRegistration(env)).toBeUndefined()

    writeServiceFile(stateHome, {
      url: 'http://127.0.0.1:4096',
      password: 123,
      pid: '42',
      id: true,
      version: 2,
    })
    expect(readLocalServiceRegistration(env)).toEqual({ url: 'http://127.0.0.1:4096' })
  })

  it('falls back to HOME/.local/state when XDG_STATE_HOME is absent', () => {
    const home = tempStateHome()
    const stateHome = join(home, '.local', 'state')
    writeServiceFile(stateHome, { url: 'http://127.0.0.1:4096', pid: 7 })

    expect(readLocalServiceRegistration({ HOME: home })).toEqual({
      url: 'http://127.0.0.1:4096',
      pid: 7,
    })
  })

  it('creates a service-mode gateway and probes through it', async () => {
    const { fetch } = serviceFetch('svc-secret')
    const registration = {
      url: 'http://127.0.0.1:4999',
      password: 'svc-secret',
      pid: 42,
    }

    const gateway = createLocalServiceGateway(registration, { fetch })
    expect(gateway.activeBackend).toEqual({
      mode: 'service',
      url: 'http://127.0.0.1:4999',
      pid: 42,
    })

    const probed = await probeLocalService(registration, 500, { fetch })
    expect(probed.gateway.activeBackend.mode).toBe('service')
    expect(probed.probe).toMatchObject({ ok: true, code: 'ok', version: '2.5.1' })
  })

  it('uses an already-running registration without spawning', async () => {
    const stateHome = tempStateHome()
    const registration = {
      url: 'http://127.0.0.1:4999',
      password: 'svc-secret',
      pid: 42,
      version: '2.5.1',
    }
    writeServiceFile(stateHome, registration)
    const { fetch } = serviceFetch('svc-secret')
    const { spawn, calls } = fakeSpawn()

    const result = await ensureLocalService('/fake/opencode', {
      env: { XDG_STATE_HOME: stateHome },
      fetch,
      spawn,
      startupTimeoutMs: 1_000,
      pollIntervalMs: 5,
    })

    expect(calls).toHaveLength(0)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.probe).toMatchObject({ ok: true, code: 'ok', version: '2.5.1' })
    expect(result.endpoint.registration).toEqual(registration)
    expect(result.endpoint.url).toBe('http://127.0.0.1:4999')
    expect(result.endpoint.pid).toBe(42)
    expect(result.endpoint.version).toBe('2.5.1')
    expect(result.endpoint.gateway.activeBackend).toEqual({
      mode: 'service',
      url: 'http://127.0.0.1:4999',
      pid: 42,
    })
  })

  it('starts the service via service start and waits for its registration', async () => {
    const stateHome = tempStateHome()
    const { fetch } = serviceFetch('started-secret')
    const { spawn, calls } = fakeSpawn((child) => {
      setTimeout(() => {
        writeServiceFile(stateHome, {
          url: 'http://127.0.0.1:5010',
          password: 'started-secret',
          pid: 77,
          version: '2.5.1',
        })
        child.exit(0)
      }, 15)
    })

    const result = await ensureLocalService('/opt/opencode', {
      env: { XDG_STATE_HOME: stateHome, CUSTOM_FLAG: 'yes' },
      fetch,
      spawn,
      startupTimeoutMs: 1_000,
      pollIntervalMs: 5,
    })

    expect(calls).toHaveLength(1)
    expect(calls[0]?.command).toBe('/opt/opencode')
    expect(calls[0]?.args).toEqual(['service', 'start'])
    expect(calls[0]?.options).toMatchObject({
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    expect(calls[0]?.options?.env?.XDG_STATE_HOME).toBe(stateHome)
    expect(calls[0]?.options?.env?.CUSTOM_FLAG).toBe('yes')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.endpoint.url).toBe('http://127.0.0.1:5010')
    expect(result.endpoint.pid).toBe(77)
    expect(result.endpoint.version).toBe('2.5.1')
    expect(result.endpoint.registration.password).toBe('started-secret')
  })

  it('keeps the process alive while a detached service becomes ready', async () => {
    const stateHome = tempStateHome()
    const server = createServer((_request, response) => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ version: '2.5.1', pid: 1, urls: [], paths: { tmp: '/tmp' } }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    // `opencode service start` returns before the service it launched is ready.
    const module = fileURLToPath(new URL('../src/local-service.ts', import.meta.url))
    const script = `
      import { spawn } from 'node:child_process'
      const { ensureLocalService } = await import(${JSON.stringify(module)})
      const result = await ensureLocalService('/usr/bin/env', {
        startupTimeoutMs: 10_000,
        spawn: (_command, _args, options) => spawn(process.execPath, ['-e', ''], options),
      })
      console.log(JSON.stringify({ ok: result.ok, url: result.endpoint?.url }))
    `
    const child = spawn(
      process.execPath,
      ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', script],
      { env: { ...process.env, XDG_STATE_HOME: stateHome }, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += String(chunk)))
    child.stderr.on('data', (chunk) => (stderr += String(chunk)))
    const exited = new Promise<number | null>((resolve) => child.once('close', resolve))
    const url = `http://127.0.0.1:${port}`
    const ready = setTimeout(() => writeServiceFile(stateHome, { url, version: '2.5.1' }), 2_000)
    try {
      expect(await exited, stderr).toBe(0)
      expect(JSON.parse(stdout)).toEqual({ ok: true, url })
    } finally {
      clearTimeout(ready)
      child.kill()
      server.close()
    }
  }, 20_000)

  it('fails fast when the service command exits non-zero and redacts passwords', async () => {
    const stateHome = tempStateHome()
    const { fetch } = serviceFetch('unused')
    const { spawn, calls } = fakeSpawn((child) => {
      setTimeout(() => {
        child.stderr.write('server password hunter2\nfatal: port in use\n')
      }, 0)
      setTimeout(() => {
        child.exit(1)
      }, 10)
    })

    const started = Date.now()
    const result = await ensureLocalService('/fake/opencode', {
      env: { XDG_STATE_HOME: stateHome },
      fetch,
      spawn,
      startupTimeoutMs: 5_000,
      pollIntervalMs: 5,
    })

    expect(calls).toHaveLength(1)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected failure')
    expect(result.message).toContain('exit 1')
    expect(result.message).toContain('fatal: port in use')
    expect(result.message).not.toContain('hunter2')
    expect(Date.now() - started).toBeLessThan(1_000)
  })

  it('returns an auth failure without spawning when the registration rejects the password', async () => {
    const stateHome = tempStateHome()
    writeServiceFile(stateHome, {
      url: 'http://127.0.0.1:4999',
      password: 'svc-secret',
      pid: 42,
    })
    const { fetch } = createFakeFetch(() =>
      jsonResponse({ _tag: 'UnauthorizedError', message: 'unauthorized' }, 401)
    )
    const { spawn, calls } = fakeSpawn()

    const result = await ensureLocalService('/fake/opencode', {
      env: { XDG_STATE_HOME: stateHome },
      fetch,
      spawn,
      startupTimeoutMs: 1_000,
      pollIntervalMs: 5,
    })

    expect(calls).toHaveLength(0)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected auth failure')
    expect(result.message).toMatch(/health check \(auth\)/)
  })

  it('kills the child with SIGTERM when no healthy registration appears in time', async () => {
    const stateHome = tempStateHome()
    const { fetch } = serviceFetch('unused')
    const { spawn, children } = fakeSpawn()

    const result = await ensureLocalService('/fake/opencode', {
      env: { XDG_STATE_HOME: stateHome },
      fetch,
      spawn,
      startupTimeoutMs: 80,
      pollIntervalMs: 10,
    })

    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected timeout')
    expect(result.message).toContain('did not become ready')
    expect(children[0]?.killSignals).toContain('SIGTERM')
  })
})
