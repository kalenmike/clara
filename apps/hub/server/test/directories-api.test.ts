import { describe, expect, it } from 'vitest'
import type { HarnessManager } from '../src/harness/manager.ts'
import { HarnessOfflineError } from '../src/harness/types.ts'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

type TestConnection = {
  id: string
  harnessId: string
  kind: string
  label: string
  transport: 'local'
  online: boolean
  capabilities: Record<string, unknown>
  credentialConfigured: boolean
  createdAt: number
  updatedAt: number
}

type ForwardedAction = {
  method: string
  path: string
  search?: string
  headers?: Record<string, string>
  body?: string
}

function connection(overrides: Partial<TestConnection> = {}): TestConnection {
  return {
    id: 'c1',
    harnessId: 'harness-a',
    kind: 'opencode',
    label: 'Test Harness',
    transport: 'local',
    online: true,
    capabilities: { directories: { list: true, create: true } },
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

function fakeHarness(
  connections: TestConnection[],
  handler: (action: ForwardedAction) => Response | Promise<Response>
): { harness: HarnessManager; calls: ForwardedAction[] } {
  const calls: ForwardedAction[] = []
  const harness = {
    configured: true,
    generation: 1,
    lastError: undefined,
    spaces: { locationsForDirectory: () => [] },
    list: () => connections,
    connection: (harnessID: string) => connections.find((item) => item.harnessId === harnessID),
    requestFor: async (_harnessID: string, action: ForwardedAction) => {
      calls.push(action)
      return handler(action)
    },
  } as unknown as HarnessManager
  return { harness, calls }
}

function createTestApi(harness: HarnessManager) {
  const deps: ApiDependencies = {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 1,
    log: () => undefined,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers)
  headers.set('authorization', 'Bearer secret')
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

const listOutput = {
  path: '/home',
  parent: '/',
  home: '/home/user',
  data: [{ name: 'docs', path: '/home/docs' }],
  truncated: true,
}

describe('hub directory API', () => {
  it('forwards GET /v1/directories with the requested path', async () => {
    const { harness, calls } = fakeHarness([connection()], (action) =>
      json({ ...listOutput, extra: action.path })
    )
    const api = createTestApi(harness)

    const response = await api.fetch(request('/v1/directories?harnessID=harness-a&path=%2Fhome'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ...listOutput, extra: '/directories' })
    expect(calls).toEqual([
      {
        method: 'GET',
        path: '/directories',
        search: '?path=%2Fhome',
      },
    ])
  })

  it('omits the path query when listing the default directory', async () => {
    const { harness, calls } = fakeHarness([connection()], () => json(listOutput))
    const api = createTestApi(harness)

    const response = await api.fetch(request('/v1/directories?harnessID=harness-a'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(listOutput)
    expect(calls).toEqual([{ method: 'GET', path: '/directories' }])
  })

  it('forwards POST /v1/directories with the parent and path body', async () => {
    const { harness, calls } = fakeHarness([connection()], () =>
      json({ name: 'projects', path: '/home/projects', extra: 'kept' })
    )
    const api = createTestApi(harness)

    const response = await api.fetch(
      request('/v1/directories', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          harnessID: 'harness-a',
          parent: '/home',
          path: '/home/projects',
        }),
      })
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      name: 'projects',
      path: '/home/projects',
      extra: 'kept',
    })
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/directories',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ parent: '/home', path: '/home/projects' }),
      },
    ])
  })

  it('rejects listing when the harness lacks directories.list', async () => {
    const { harness, calls } = fakeHarness(
      [connection({ capabilities: { directories: { list: false, create: true } } })],
      () => json(listOutput)
    )
    const api = createTestApi(harness)

    const response = await api.fetch(request('/v1/directories?harnessID=harness-a'))

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: {
        code: 'unsupported',
        message: 'Test Harness does not support host directory listing',
      },
    })
    expect(calls).toEqual([])
  })

  it('rejects creating when the harness lacks directories.create', async () => {
    const { harness, calls } = fakeHarness(
      [connection({ capabilities: { directories: { list: true, create: false } } })],
      () => json({ name: 'projects', path: '/home/projects' })
    )
    const api = createTestApi(harness)

    const response = await api.fetch(
      request('/v1/directories', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          harnessID: 'harness-a',
          parent: '/home',
          path: '/home/projects',
        }),
      })
    )

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: {
        code: 'unsupported',
        message: 'Test Harness does not support host directory creation',
      },
    })
    expect(calls).toEqual([])
  })

  it('requires a known harness id', async () => {
    const { harness, calls } = fakeHarness([connection()], () => json(listOutput))
    const api = createTestApi(harness)

    const missing = await api.fetch(request('/v1/directories'))
    expect(missing.status).toBe(400)

    const unknown = await api.fetch(request('/v1/directories?harnessID=missing'))
    expect(unknown.status).toBe(404)
    expect(await unknown.json()).toMatchObject({
      error: { code: 'harness_missing' },
    })
    expect(calls).toEqual([])
  })

  it('validates the create body', async () => {
    const { harness } = fakeHarness([connection()], () =>
      json({ name: 'projects', path: '/home/projects' })
    )
    const api = createTestApi(harness)

    const response = await api.fetch(
      request('/v1/directories', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ harnessID: 'harness-a', parent: '/home', path: '' }),
      })
    )

    expect(response.status).toBe(400)
  })

  it('propagates offline harness errors', async () => {
    const { harness } = fakeHarness([connection()], () => {
      throw new HarnessOfflineError()
    })
    const api = createTestApi(harness)

    const response = await api.fetch(request('/v1/directories?harnessID=harness-a'))

    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({
      error: {
        code: 'harness_offline',
        message: 'The harness adapter is offline',
      },
    })
  })
})
