import { createServer, type IncomingMessage, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { LabServiceStatus } from '@clara/api-contract'
import {
  readComposition,
  readControlRequest,
  serviceControlPaths,
  writeComposition,
  writeControlResult,
  writeServicesState,
  defaultComposition,
  withAdapterIntent,
  withRunnerIntent,
  withServiceIntent,
  type ControlRequest,
  type ControlResult,
} from '@clara/service-control'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies, LabEndpoint, LocalServiceControl } from '../src/api/context.ts'
import { canControlLabService, readLabServiceStatus } from '../src/lab/status.ts'

const servers: Server[] = []
const roots: string[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempDir(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-lab-service-'))
  roots.push(root)
  return root
}

type LabReply = { status?: number; body?: unknown; raw?: string }

async function startLab(
  handler: (path: string, request: IncomingMessage) => LabReply = () => ({
    body: labHealth(),
  })
): Promise<{ endpoint: LabEndpoint; seen: string[] }> {
  const seen: string[] = []
  const server = createServer((request, response) => {
    const path = request.url ?? ''
    seen.push(path)
    const reply = handler(path, request)
    response.statusCode = reply.status ?? 200
    response.setHeader('content-type', 'application/json')
    response.end(reply.raw ?? JSON.stringify(reply.body ?? {}))
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return { endpoint: { url: `http://127.0.0.1:${port}`, token: 'lab-token' }, seen }
}

async function closedLoopbackUrl(): Promise<string> {
  const server = createServer((_request, response) => response.end())
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return `http://127.0.0.1:${port}`
}

function labHealth(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    service: 'clara-lab',
    version: 'test',
    workspace: '/workspace',
    engineWorkspace: '/workspace',
    connected: true,
    tokenPresent: true,
    ...overrides,
  }
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fakeFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>
): typeof globalThis.fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    return handler(request.url, init)
  }) as typeof globalThis.fetch
}

function liveControl(
  options: { live?: boolean; containerized?: boolean; env?: NodeJS.ProcessEnv } = {}
): LocalServiceControl {
  const root = tempDir()
  const paths = serviceControlPaths({
    configDir: join(root, 'config'),
    dataDir: join(root, 'data'),
  })
  if (options.live !== false) {
    writeServicesState(paths.stateFile, {
      schemaVersion: 1,
      supervisor: {
        pid: process.pid,
        startedAt: new Date().toISOString(),
        services: ['hub'],
        desired: ['hub'],
        state: 'running',
      },
      services: {
        hub: { pid: process.pid, state: 'running', port: 8792, restarts: 0 },
      },
      updatedAt: new Date().toISOString(),
    })
  }
  return {
    paths,
    env: options.env ?? {
      ...process.env,
      CLARA_CONFIG_DIR: paths.configDir,
      CLARA_DATA_DIR: paths.dataDir,
    },
    ...(options.containerized ? { containerized: true } : {}),
  }
}

function createApi(
  options: {
    lab?: () => LabEndpoint | undefined
    labService?: () => LocalServiceControl | undefined
  } = {}
) {
  const deps = {
    harness: {},
    info: {},
    startedAt: Date.now(),
    canAccess: () => true,
    sessionCount: () => 0,
    ...(options.lab ? { lab: options.lab } : {}),
    ...(options.labService ? { labService: options.labService } : {}),
    log: () => undefined,
  } as unknown as ApiDependencies
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://clara.local${path}`, {
    ...init,
    headers: {
      'x-clara-agent': '1',
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    },
  })
}

async function waitFor<T>(check: () => T | undefined, timeoutMs = 2_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = check()
    if (value !== undefined) return value
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('timed out waiting for condition')
}

function controlResult(request: ControlRequest, ok: boolean, error?: string): ControlResult {
  return {
    schemaVersion: 1,
    id: request.id,
    supervisorPid: process.pid,
    action: request.action,
    ok,
    services: [
      {
        name: 'lab',
        state: ok ? 'running' : 'failed',
        already: false,
        ...(error ? { error } : {}),
      },
    ],
    finishedAt: new Date().toISOString(),
  }
}

async function body<T>(response: Response): Promise<T> {
  return (await response.json()) as T
}

describe('lab service classification', () => {
  it('reports a disabled bridge without probing', async () => {
    const status = await readLabServiceStatus({})
    expect(status).toMatchObject({ state: 'disabled', controllable: false })
    expect(status.error).toContain('CLARA_LAB_URL')
  })

  it('reports running health with its bridge token', async () => {
    let seenAuthorization: string | null = null
    const endpoint: LabEndpoint = { url: 'http://127.0.0.1:8791', token: 'bridge-token' }
    const status = await readLabServiceStatus(
      { lab: () => endpoint },
      {
        fetch: fakeFetch((url, init) => {
          seenAuthorization = new Headers(init?.headers).get('authorization')
          expect(url).toBe('http://127.0.0.1:8791/api/health')
          return jsonResponse(labHealth())
        }),
      }
    )

    expect(seenAuthorization).toBe('Bearer bridge-token')
    expect(status).toMatchObject({
      state: 'running',
      health: { ok: true, service: 'clara-lab', connected: true, tokenPresent: true },
      controllable: false,
    })
    expect(status.error).toBeUndefined()
  })

  it('keeps running but exposes a readable warning when the engine is disconnected', async () => {
    const withError = await readLabServiceStatus(
      { lab: () => ({ url: 'http://127.0.0.1:8791' }) },
      {
        fetch: fakeFetch(() =>
          jsonResponse(labHealth({ connected: false, lastError: 'engine refused the token' }))
        ),
      }
    )
    expect(withError).toMatchObject({
      state: 'running',
      error: 'engine refused the token',
      health: { connected: false, lastError: 'engine refused the token' },
    })

    const missingToken = await readLabServiceStatus(
      { lab: () => ({ url: 'http://127.0.0.1:8791' }) },
      {
        fetch: fakeFetch(() => jsonResponse(labHealth({ connected: false, tokenPresent: false }))),
      }
    )
    expect(missingToken.state).toBe('running')
    expect(missingToken.error).toMatch(/engine token is missing/)
  })

  it('classifies an unreachable local endpoint as stopped and a remote one as unreachable', async () => {
    const closed = await closedLoopbackUrl()
    const stopped = await readLabServiceStatus({ lab: () => ({ url: closed }) })
    expect(stopped).toMatchObject({ state: 'stopped', controllable: false })
    expect(stopped.error).toMatch(/not running|did not answer/)

    const unreachable = await readLabServiceStatus(
      { lab: () => ({ url: 'http://lab.example:8791' }) },
      { fetch: fakeFetch(() => Promise.reject(new Error('connection refused'))) }
    )
    expect(unreachable).toMatchObject({ state: 'unreachable', controllable: false })
    expect(unreachable.error).toContain('http://lab.example:8791')
  })

  it('classifies auth failures as unauthorized', async () => {
    for (const status of [401, 403]) {
      const result = await readLabServiceStatus(
        { lab: () => ({ url: 'http://127.0.0.1:8791', token: 'wrong' }) },
        {
          fetch: fakeFetch(() =>
            jsonResponse({ error: { code: 'unauthorized', message: 'invalid token' } }, status)
          ),
        }
      )
      expect(result).toMatchObject({ state: 'unauthorized', controllable: false })
      expect(result.error).toContain('CLARA_LAB_TOKEN')
    }
  })

  it('classifies HTTP and payload failures as error', async () => {
    const httpError = await readLabServiceStatus(
      { lab: () => ({ url: 'http://127.0.0.1:8791' }) },
      { fetch: fakeFetch(() => jsonResponse({ error: { code: 'boom' } }, 500)) }
    )
    expect(httpError).toMatchObject({ state: 'error' })
    expect(httpError.error).toContain('HTTP 500')

    const invalidPayload = await readLabServiceStatus(
      { lab: () => ({ url: 'http://127.0.0.1:8791' }) },
      { fetch: fakeFetch(() => jsonResponse({ service: 'something-else' })) }
    )
    expect(invalidPayload).toMatchObject({ state: 'error' })
    expect(invalidPayload.error).toMatch(/invalid health response/)

    const invalidJson = await readLabServiceStatus(
      { lab: () => ({ url: 'http://127.0.0.1:8791' }) },
      { fetch: fakeFetch(() => new Response('not json', { status: 200 })) }
    )
    expect(invalidJson.state).toBe('error')
  })
})

describe('lab service controllability', () => {
  it('requires a loopback endpoint, a live supervisor, and a host-managed hub', () => {
    const endpoint: LabEndpoint = { url: 'http://127.0.0.1:8791' }
    const control = liveControl()

    expect(canControlLabService(endpoint, control)).toBe(true)
    expect(canControlLabService({ url: 'http://127.0.0.1:8791' }, undefined)).toBe(false)
    expect(canControlLabService(undefined, control)).toBe(false)
    expect(canControlLabService({ url: 'http://lab.example:8791' }, control)).toBe(false)
    expect(
      canControlLabService(endpoint, {
        ...control,
        containerized: true,
      })
    ).toBe(false)
    expect(canControlLabService(endpoint, liveControl({ live: false }))).toBe(false)
  })

  it('reports controllability on the status response', async () => {
    const control = liveControl()
    const status = await readLabServiceStatus(
      {
        lab: () => ({ url: 'http://127.0.0.1:8791' }),
        labService: () => control,
      },
      { fetch: fakeFetch(() => jsonResponse(labHealth())) }
    )
    expect(status).toMatchObject({ state: 'running', controllable: true })
  })
})

describe('lab service routes', () => {
  it('serves status from the hub route instead of the lab tunnel', async () => {
    const lab = await startLab()
    const control = liveControl()
    const api = createApi({ lab: () => lab.endpoint, labService: () => control })

    const response = await api.fetch(request('/v1/lab/service'))
    expect(response.status).toBe(200)
    const status = await body<LabServiceStatus>(response)
    expect(status).toMatchObject({
      state: 'running',
      controllable: true,
      health: { ok: true, service: 'clara-lab', connected: true },
    })
    expect(lab.seen).toEqual(['/api/health'])
  })

  it('returns disabled status without a lab endpoint', async () => {
    const api = createApi()
    const response = await api.fetch(request('/v1/lab/service'))
    expect(response.status).toBe(200)
    expect(await body<LabServiceStatus>(response)).toMatchObject({
      state: 'disabled',
      controllable: false,
    })
  })

  it('includes the lab service routes in the OpenAPI document', async () => {
    const api = createApi()
    const response = await api.fetch(request('/openapi.json'))
    expect(response.status).toBe(200)
    const document = (await response.json()) as { paths: Record<string, unknown> }
    expect(document.paths['/v1/lab/service']).toBeDefined()
    expect(document.paths['/v1/lab/service/start']).toBeDefined()
    expect(document.paths['/v1/lab/service/restart']).toBeDefined()
  })
})

describe('lab service control', () => {
  it('starts the lab through the supervisor and persists only the lab intent', async () => {
    const root = tempDir()
    const compositionFile = join(root, 'custom-composition.json')
    const base = liveControl()
    const control: LocalServiceControl = {
      ...base,
      env: {
        ...base.env,
        CLARA_COMPOSITION_FILE: compositionFile,
      },
    }
    const initial = withRunnerIntent(
      withAdapterIntent(
        withServiceIntent(withServiceIntent(defaultComposition(), 'engine', true), 'panel', true),
        'opencode',
        true
      ),
      'hub',
      true
    )
    writeComposition(control.paths, initial, control.env)

    let healthy = false
    const lab = await startLab(() =>
      healthy
        ? { body: labHealth() }
        : { status: 503, body: { error: { code: 'unavailable', message: 'not ready' } } }
    )
    const api = createApi({ lab: () => lab.endpoint, labService: () => control })
    const pending = api.fetch(request('/v1/lab/service/start', { method: 'POST' }))

    const requestFile = await waitFor(() => readControlRequest(control.paths.controlRequestFile))
    expect(requestFile).toMatchObject({
      action: 'start',
      services: ['lab'],
      supervisorPid: process.pid,
      requestedBy: `hub ${process.pid}`,
    })
    expect(readComposition(control.paths, control.env)).toEqual({
      ...initial,
      services: { ...initial.services, lab: true },
    })

    healthy = true
    writeControlResult(control.paths.controlResultFile, controlResult(requestFile, true))
    const response = await pending
    expect(response.status).toBe(200)
    expect(await body<LabServiceStatus>(response)).toMatchObject({
      state: 'running',
      controllable: true,
      health: { ok: true, service: 'clara-lab' },
    })
    expect(lab.seen).toEqual(['/api/health'])
  })

  it('restarts through the supervisor, persists intent, and retries a brief unhealthy window', async () => {
    const base = liveControl()
    const initial = withServiceIntent(defaultComposition(), 'engine', true)
    writeComposition(base.paths, initial, base.env)

    let ready = false
    let healthCalls = 0
    const lab = await startLab(() => {
      if (!ready) {
        return { status: 503, body: { error: { code: 'unavailable', message: 'restarting' } } }
      }
      healthCalls++
      return healthCalls === 1
        ? { status: 503, body: { error: { code: 'unavailable', message: 'still starting' } } }
        : { body: labHealth() }
    })
    const api = createApi({ lab: () => lab.endpoint, labService: () => base })
    const pending = api.fetch(request('/v1/lab/service/restart', { method: 'POST' }))

    const requestFile = await waitFor(() => readControlRequest(base.paths.controlRequestFile))
    expect(requestFile).toMatchObject({ action: 'restart', services: ['lab'] })
    expect(readComposition(base.paths, base.env)).toEqual({
      ...initial,
      services: { ...initial.services, lab: true },
    })

    ready = true
    writeControlResult(base.paths.controlResultFile, controlResult(requestFile, true))
    const response = await pending
    expect(response.status).toBe(200)
    const status = await body<LabServiceStatus>(response)
    expect(status).toMatchObject({ state: 'running', controllable: true })
    expect(healthCalls).toBeGreaterThanOrEqual(2)
    expect(lab.seen.every((path) => path === '/api/health')).toBe(true)
  })

  it('returns a clear API error when the supervisor control fails', async () => {
    const base = liveControl()
    const initial = withServiceIntent(defaultComposition(), 'engine', true)
    writeComposition(base.paths, initial, base.env)
    const lab = await startLab(() => ({
      status: 503,
      body: { error: { code: 'unavailable', message: 'not ready' } },
    }))
    const api = createApi({ lab: () => lab.endpoint, labService: () => base })
    const pending = api.fetch(request('/v1/lab/service/start', { method: 'POST' }))

    const requestFile = await waitFor(() => readControlRequest(base.paths.controlRequestFile))
    writeControlResult(
      base.paths.controlResultFile,
      controlResult(requestFile, false, 'lab did not become healthy')
    )
    const response = await pending
    expect(response.status).toBe(503)
    expect(await body<{ error: { code: string; message: string } }>(response)).toMatchObject({
      error: { code: 'lab_control_failed', message: 'lab did not become healthy' },
    })
  })

  it('refuses start and restart when no live local supervisor can control the lab', async () => {
    const lab = await startLab(() => ({
      status: 503,
      body: { error: { code: 'unavailable', message: 'not ready' } },
    }))

    for (const control of [liveControl({ live: false }), liveControl({ containerized: true })]) {
      const api = createApi({
        lab: () => lab.endpoint,
        labService: () => control,
      })
      for (const path of ['/v1/lab/service/start', '/v1/lab/service/restart']) {
        const response = await api.fetch(request(path, { method: 'POST' }))
        expect(response.status).toBe(409)
        expect(await body<{ error: { code: string; message: string } }>(response)).toMatchObject({
          error: {
            code: 'lab_control_unavailable',
            message: expect.stringContaining('clara services lab'),
          },
        })
      }
    }

    const remote = createApi({
      lab: () => ({ url: 'http://lab.example:8791' }),
      labService: () => liveControl(),
    })
    const remoteResponse = await remote.fetch(request('/v1/lab/service/start', { method: 'POST' }))
    expect(remoteResponse.status).toBe(409)
  })

  it('refuses to control a disabled bridge', async () => {
    const disabled = createApi({ labService: () => liveControl() })
    const response = await disabled.fetch(request('/v1/lab/service/start', { method: 'POST' }))
    expect(response.status).toBe(409)
    expect(await body<{ error: { code: string } }>(response)).toMatchObject({
      error: { code: 'lab_control_unavailable' },
    })
  })

  it('does not persist lab intent when the supervisor cannot be controlled', async () => {
    const base = liveControl({ live: false })
    const initial = defaultComposition()
    writeComposition(base.paths, initial, base.env)
    const lab = await startLab(() => ({
      status: 503,
      body: { error: { code: 'unavailable', message: 'not ready' } },
    }))
    const api = createApi({ lab: () => lab.endpoint, labService: () => base })
    const response = await api.fetch(request('/v1/lab/service/restart', { method: 'POST' }))
    expect(response.status).toBe(409)
    expect(readComposition(base.paths, base.env)).toEqual(initial)
  })
})
