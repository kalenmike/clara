import { describe, expect, it } from 'vitest'
import type { HarnessManager } from '../src/harness/manager.ts'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { RegistryService } from '../src/registry/registry-service.ts'
import type { RoutingService } from '../src/routing/service.ts'
import type { SpaceStore } from '../src/spaces/store.ts'

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const connection = {
  id: 'h1',
  harnessId: 'harness-a',
  kind: 'opencode',
  label: 'Test OpenCode',
  transport: 'local' as const,
  online: true,
  capabilities: {},
  credentialConfigured: true,
  createdAt: 1,
  updatedAt: 1,
}

function fakeSpaces(): SpaceStore {
  const record = {
    space: {
      id: 's1',
      name: 'Demo',
      createdAt: 1,
      updatedAt: 2,
      lastActiveAt: 3,
    },
    deviceHarnessIDs: [],
    projects: [],
  }
  return {
    list: () => [record],
    get: (spaceID: string) => (spaceID === 's1' ? record : undefined),
    linksForSpace: () => [],
    locationsForDirectory: () => [],
  } as unknown as SpaceStore
}

function fakeHarness(): HarnessManager {
  const harness = {
    configured: true,
    generation: 3,
    active: connection,
    lastError: undefined,
    harnessId: 'harness-a',
    spaces: fakeSpaces(),
    list: () => [connection],
    connection: () => connection,
    overlayThreadList: (value: { data: unknown[]; cursor: unknown }) => value,
    request: async (action: { path: string }): Promise<Response> => {
      if (action.path === '/harness/info' || action.path === '/api/info') {
        return json({ version: '9.9.9', pid: 42, urls: [], paths: { tmp: '/tmp' } })
      }
      if (action.path === '/projects' || action.path === '/api/project') {
        return json([
          {
            id: 'p1',
            canonical: '/repo/demo',
            name: 'Demo',
            time: { created: 1, updated: 2, active: 3 },
            sandboxes: [],
          },
        ])
      }
      if (action.path === '/threads' || action.path === '/api/session')
        return json({ data: [], cursor: {} })
      if (action.path === '/threads/active' || action.path === '/api/session/active')
        return json({})
      return json({ error: { code: 'not_found', message: 'not found' } }, 404)
    },
  } as unknown as HarnessManager & {
    request: (action: { path: string }) => Promise<Response>
  }
  ;(
    harness as unknown as {
      requestFor: (harnessID: string, action: { path: string }) => Promise<Response>
    }
  ).requestFor = (_harnessID, action) => harness.request(action)
  return harness
}

function createTestApi(
  harness: HarnessManager = fakeHarness(),
  extra: Partial<ApiDependencies> = {}
) {
  const deps: ApiDependencies = {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 2,
    log: () => undefined,
    ...extra,
  }
  return createApiApp(deps, { token: 'secret' })
}

const adapterManifest = {
  schemaVersion: 1 as const,
  harness: 'opencode',
  version: '0.1.0',
  install: 'https://clara.example/adapters/opencode/install.sh',
  installSha256: 'a'.repeat(64),
  artifacts: {},
}

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://clara.local${path}`, init)
}

describe('hub API', () => {
  it('serves the OpenAPI document with Clara components', async () => {
    const api = createTestApi()
    const response = await api.fetch(request('/openapi.json'))
    expect(response.status).toBe(200)
    const document = (await response.json()) as {
      paths: Record<string, unknown>
      components: { schemas: Record<string, unknown> }
    }
    expect(document.paths['/v1/spaces']).toBeDefined()
    expect(document.paths['/v1/threads/{threadID}/messages']).toBeDefined()
    expect(document.paths['/v1/routing']).toBeDefined()
    expect(document.paths['/v1/routing/catalog']).toBeDefined()
    expect(document.paths['/v1/registry-sources']).toBeDefined()
    expect(document.paths['/v1/clients']).toBeDefined()
    expect(document.paths['/v1/devices']).toBeDefined()
    expect(document.paths['/v1/devices/pairings']).toBeDefined()
    expect(document.paths['/v1/devices/revoke-all']).toBeDefined()
    expect(document.paths['/v1/devices/{id}']).toBeDefined()
    expect(document.paths['/v1/harness/pairings']).toBeDefined()
    expect(document.paths['/v1/harness/pairings/{id}']).toBeDefined()
    expect(document.paths['/v1/registry-sources/{id}']).toBeDefined()
    expect(document.paths['/v1/registry-sources/{id}/check']).toBeDefined()
    expect(document.paths['/v1/registry/catalog']).toBeDefined()
    expect(document.components.schemas.ClaraThread).toBeDefined()
    expect(document.components.schemas.ClaraSpace).toBeDefined()
    expect(document.components.schemas.ClaraProject).toBeDefined()
  })

  it('serves routing and registry control-plane routes', async () => {
    const api = createTestApi(fakeHarness(), {
      routing: () =>
        ({
          read: async () => ({ workspace: '/work', scopes: [] }),
        }) as unknown as RoutingService,
      registry: () =>
        ({
          sources: async () => ({
            path: '/tmp/clara/config.json',
            provider: 'clara' as const,
            checkedAt: '2026-01-01T00:00:00.000Z',
            sources: [],
          }),
        }) as unknown as RegistryService,
    })

    const routing = await api.fetch(
      request('/v1/routing', { headers: { authorization: 'Bearer secret' } })
    )
    expect(routing.status).toBe(200)
    expect(await routing.json()).toEqual({ workspace: '/work', scopes: [] })

    const registry = await api.fetch(
      request('/v1/registry-sources', { headers: { authorization: 'Bearer secret' } })
    )
    expect(registry.status).toBe(200)
    expect(await registry.json()).toMatchObject({
      path: '/tmp/clara/config.json',
      sources: [],
    })
  })

  it('rejects local HTTP requests without a bearer token', async () => {
    const api = createTestApi()
    const response = await api.fetch(request('/v1/spaces'))
    expect(response.status).toBe(401)
  })

  it('accepts a bearer token on the loopback API', async () => {
    const api = createTestApi()
    const response = await api.fetch(
      request('/v1/spaces', { headers: { authorization: 'Bearer secret' } })
    )
    expect(response.status).toBe(200)
    const spaces = (await response.json()) as Array<{ id: string }>
    expect(spaces[0]?.id).toBe('s1')
  })

  it('rejects an invalid upstream payload with upstream_invalid', async () => {
    const harness = fakeHarness()
    ;(harness as unknown as { request: () => Promise<Response> }).request = async () =>
      json({ id: 'incomplete-location' })
    const api = createTestApi(harness)
    const response = await api.fetch(
      request('/v1/locations?directory=/repo/demo&harnessID=harness-a', {
        headers: { authorization: 'Bearer secret' },
      })
    )
    expect(response.status).toBe(502)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('upstream_invalid')
  })

  it('forwards the VCS summary route and validates adapter output', async () => {
    const requests: Array<{ method: string; path: string; search?: string }> = []
    const harness = fakeHarness()
    ;(
      harness as unknown as {
        request: (action: { method: string; path: string; search?: string }) => Promise<Response>
      }
    ).request = async (action) => {
      requests.push(action)
      if (action.path === '/vcs/summary') {
        return json({
          location: { directory: '/repo/demo' },
          data: {
            provider: 'git',
            branch: { current: 'main', default: 'main' },
            base: null,
            dirty: false,
            ahead: 0,
            behind: 0,
          },
        })
      }
      return json({ error: { code: 'not_found', message: 'not found' } }, 404)
    }
    const api = createTestApi(harness)
    const response = await api.fetch(
      request('/v1/vcs/summary?directory=/repo/demo&harnessID=harness-a', {
        headers: { authorization: 'Bearer secret' },
      })
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location: { directory: '/repo/demo' },
      data: {
        provider: 'git',
        branch: { current: 'main', default: 'main' },
        base: null,
        dirty: false,
        ahead: 0,
        behind: 0,
      },
    })
    expect(requests).toEqual([
      expect.objectContaining({
        method: 'GET',
        path: '/vcs/summary',
        search: '?directory=%2Frepo%2Fdemo',
      }),
    ])
  })

  it('forwards plan usage and rejects a malformed adapter answer', async () => {
    const requests: Array<{ method: string; path: string; search?: string }> = []
    const usage = {
      providerID: 'anthropic',
      plan: 'Claude Max',
      windows: [{ id: 'five_hour', label: '5-hour limit', usedPercent: 38, resetsAt: 1 }],
    }
    let body: unknown = { data: usage }
    const harness = fakeHarness()
    ;(
      harness as unknown as {
        request: (action: { method: string; path: string; search?: string }) => Promise<Response>
      }
    ).request = async (action) => {
      requests.push(action)
      return json(body)
    }
    const api = createTestApi(harness)
    const read = () =>
      api.fetch(
        request('/v1/usage?directory=/repo/demo&harnessID=harness-a', {
          headers: { authorization: 'Bearer secret' },
        })
      )

    const response = await read()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: usage })
    expect(requests).toEqual([
      expect.objectContaining({
        method: 'GET',
        path: '/usage',
        search: '?directory=%2Frepo%2Fdemo',
      }),
    ])

    body = { data: null }
    expect(await (await read()).json()).toEqual({ data: null })

    body = { data: { plan: 'Claude Max' } }
    expect((await read()).status).toBe(502)
  })

  it('forwards a branch VCS diff as GET with context 0', async () => {
    const requests: Array<{ method: string; path: string; search?: string }> = []
    const harness = fakeHarness()
    ;(
      harness as unknown as {
        request: (action: { method: string; path: string; search?: string }) => Promise<Response>
      }
    ).request = async (action) => {
      requests.push(action)
      if (action.path === '/vcs/diff') {
        return json({ location: { directory: '/repo/demo' }, data: [] })
      }
      return json({ error: { code: 'not_found', message: 'not found' } }, 404)
    }
    const api = createTestApi(harness)
    const response = await api.fetch(
      request(
        '/v1/vcs/diff?directory=/repo/demo&harnessID=harness-a&mode=branch&base=main&context=0',
        {
          headers: { authorization: 'Bearer secret' },
        }
      )
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ location: { directory: '/repo/demo' }, data: [] })
    const call = requests.at(-1)
    expect(call).toMatchObject({ method: 'GET', path: '/vcs/diff' })
    expect(new URLSearchParams(call?.search ?? '').get('context')).toBe('0')
  })

  it('accepts the trusted agent header from the WebSocket bridge', async () => {
    const api = createTestApi()
    const response = await api.fetch(
      request('/v1/threads?harnessID=harness-a', { headers: { 'x-clara-agent': '1' } })
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: [], cursor: {} })
  })

  it('rejects writes from a read-only client', async () => {
    const api = createTestApi()
    const response = await api.fetch(
      request('/v1/threads', {
        method: 'POST',
        headers: {
          authorization: 'Bearer secret',
          'x-clara-readonly': '1',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ title: 'New' }),
      })
    )
    expect(response.status).toBe(403)
  })

  it('issues an adapter pairing and serves its manifest', async () => {
    const inputs: Array<Record<string, unknown>> = []
    const api = createTestApi(fakeHarness(), {
      createAdapterPairing: async (input) => {
        inputs.push(input)
        const transport = input.transport ?? 'relay'
        return {
          pairing: {
            id: 'pair-1',
            kind: input.kind,
            label: 'OpenCode',
            code: 'clara-harness1_code',
            transport,
            ...(input.method ? { installMethod: input.method } : {}),
            wsUrl:
              transport === 'forward' ? 'ws://127.0.0.1:9123/ws' : 'wss://relay.example/room/room',
            room: transport === 'relay' ? 'room' : 'local',
            fingerprint: 'fp',
            expiresAt: new Date(1_000).toISOString(),
            createdAt: new Date(0).toISOString(),
          },
          manifest: adapterManifest,
          command: 'curl -fsSL https://clara.example/adapters/opencode/install.sh | sh',
          deepLink: 'clara://adapter?code=clara-harness1_code&kind=opencode',
        }
      },
      adapterManifest: async () => ({
        manifest: adapterManifest,
        registryId: 'official',
        provider: 'clara',
        sourceUrl: 'https://registry.test/v1',
      }),
    })

    const pairing = await api.fetch(
      request('/v1/harness/pairings', {
        method: 'POST',
        headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'opencode',
          method: 'ssh',
          transport: 'local',
          wsUrl: 'ws://192.168.1.20:8788/ws',
          opencodeUrl: 'http://127.0.0.1:4096',
        }),
      })
    )
    expect(pairing.status).toBe(200)
    expect(await pairing.json()).toMatchObject({
      pairing: { kind: 'opencode' },
      deepLink: 'clara://adapter?code=clara-harness1_code&kind=opencode',
    })
    expect(inputs).toEqual([
      {
        kind: 'opencode',
        method: 'ssh',
        transport: 'local',
        wsUrl: 'ws://192.168.1.20:8788/ws',
        opencodeUrl: 'http://127.0.0.1:4096',
      },
    ])

    const manifest = await api.fetch(
      request('/v1/harness/adapters/opencode', {
        headers: { authorization: 'Bearer secret' },
      })
    )
    expect(manifest.status).toBe(200)
    expect(await manifest.json()).toMatchObject({ manifest: { version: '0.1.0' } })

    const pi = await api.fetch(
      request('/v1/harness/pairings', {
        method: 'POST',
        headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'pi', harnessPath: '/opt/My Tools/pi' }),
      })
    )
    expect(pi.status).toBe(200)
    expect(inputs.at(-1)).toEqual({ kind: 'pi', harnessPath: '/opt/My Tools/pi' })

    const forward = await api.fetch(
      request('/v1/harness/pairings', {
        method: 'POST',
        headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'opencode',
          method: 'ssh',
          transport: 'forward',
          registryId: 'dev',
          forward: { alias: 'build-box', user: 'dev', port: 2222, remotePort: 9123 },
        }),
      })
    )
    expect(forward.status).toBe(200)
    expect(await forward.json()).toMatchObject({
      pairing: { transport: 'forward', installMethod: 'ssh', wsUrl: 'ws://127.0.0.1:9123/ws' },
    })
    expect(inputs.at(-1)).toEqual({
      kind: 'opencode',
      method: 'ssh',
      transport: 'forward',
      registryId: 'dev',
      forward: { alias: 'build-box', user: 'dev', port: 2222, remotePort: 9123 },
    })

    const invalid = await api.fetch(
      request('/v1/harness/pairings', {
        method: 'POST',
        headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'opencode', label: 'removed field' }),
      })
    )
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({
      error: { code: 'invalid_body', message: 'Invalid or unknown field: label' },
    })
  })

  it('serves the verified theme catalog and theme file bytes', async () => {
    const theme = '{"id":"aurora","name":"Aurora"}'
    const requested: Array<Record<string, string>> = []
    const api = createTestApi(fakeHarness(), {
      themeCatalog: async () => ({
        provider: 'clara',
        checkedAt: new Date(0).toISOString(),
        sources: [],
        themes: [
          {
            registryId: 'official',
            provider: 'clara',
            product: 'aurora',
            version: '1.0.0',
            id: 'aurora',
            name: 'Aurora',
            file: '1.0.0/themes/aurora.json',
            sha256: 'a'.repeat(64),
            selected: true,
            priority: 100,
            trusted: true,
            signed: true,
            stale: false,
          },
        ],
      }),
      themeFile: async (input) => {
        requested.push(input)
        return {
          bytes: Buffer.from(theme),
          contentType: 'application/json; charset=utf-8',
          url: 'https://registry.test/v1/theme.json',
        }
      },
    })

    const catalog = await api.fetch(
      request('/v1/themes', { headers: { authorization: 'Bearer secret' } })
    )
    expect(catalog.status).toBe(200)
    expect(await catalog.json()).toMatchObject({
      provider: 'clara',
      themes: [{ registryId: 'official', id: 'aurora', selected: true }],
    })

    const file = await api.fetch(
      request('/v1/themes/official/clara/aurora/1.0.0/1.0.0/themes/aurora.json', {
        headers: { authorization: 'Bearer secret' },
      })
    )
    expect(file.status).toBe(200)
    expect(file.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(await file.text()).toBe(theme)
    expect(requested[0]).toMatchObject({
      registryId: 'official',
      provider: 'clara',
      product: 'aurora',
      version: '1.0.0',
      file: '1.0.0/themes/aurora.json',
    })
  })

  it('returns hub and harness status without adapter endpoints', async () => {
    const api = createTestApi(undefined, {
      info: {
        version: '0.1.0',
        protocol: 1,
        endpoints: { web: 'https://clara.example.com' },
      },
    })
    const response = await api.fetch(
      request('/v1/info', { headers: { authorization: 'Bearer secret' } })
    )
    expect(response.status).toBe(200)
    const info = (await response.json()) as {
      harness: { configured: boolean; generation: number }
      api: { version: string }
      agent: { endpoints?: unknown }
    }
    expect(info.harness.configured).toBe(true)
    expect(info.harness.generation).toBe(3)
    expect(info.api.version).toBe('v1')
    expect(info.agent.endpoints).toBeUndefined()
  })
})
