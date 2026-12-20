import { describe, expect, it } from 'vitest'
import type {
  ClaraHubCasesControl,
  ClaraHubConfigInfo,
  ClaraHubControls,
  ClaraHubRelayMutationResponse,
  ClaraHubRelayUpdate,
  ClaraThreadMonitorQuery,
} from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type {
  ApiDependencies,
  HubCaseSettingsSource,
  HubControlsSource,
  HubThreadMonitorSource,
} from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { PanelControlError } from '../src/panel/controls.ts'

const AUTH = { authorization: 'Bearer secret' }
const now = '2026-12-20T00:00:00.000Z'

function baseControls(): ClaraHubControls {
  return {
    stopped: false,
    features: [{ name: 'local', configured: true, desired: true, effective: true }],
    monitoring: { enabled: false },
    sync: { enabled: true, intervalMs: 30_000 },
    orchestration: { desired: false, effective: false, state: 'stopped', url: '' },
    history: { enabled: false, archiveSealDays: 30, retentionDays: 0 },
    cases: {
      enabled: false,
      target: 'thread',
      adapterId: '',
      provider: '',
      model: '',
      userTurnThreshold: 2,
      assistantMessageInterval: 4,
    },
  }
}

function configInfo(): ClaraHubConfigInfo {
  return {
    localHost: { value: '127.0.0.1', source: 'default' },
    localAccess: { value: 'loopback', source: 'default' },
    localBindHost: { value: '', source: 'default' },
    localPort: { value: 8788, source: 'default' },
    relayUrl: { value: null, source: 'none' },
    relayRoom: { value: null, source: 'none' },
    pairingBaseUrl: { value: 'https://clara.example', source: 'default' },
    vapidSubject: { value: 'https://clara.example', source: 'default' },
  }
}

function fakeControls(initial = baseControls()): {
  source: HubControlsSource
  calls: Array<{ method: string; value?: unknown }>
  setNext: (value: ClaraHubControls) => void
  failFeature?: Error
} {
  let controls = initial
  const state = {
    calls: [] as Array<{ method: string; value?: unknown }>,
    failFeature: undefined as Error | undefined,
    source: undefined as unknown as HubControlsSource,
    setNext: (value: ClaraHubControls) => {
      controls = value
    },
  }
  const relayResponse = (update?: ClaraHubRelayUpdate): ClaraHubRelayMutationResponse => {
    const base = configInfo()
    const url = update?.url ?? base.relayUrl.value
    return {
      config: {
        ...base,
        relayUrl: { value: url ?? null, source: url ? 'file' : 'none' },
      },
    }
  }
  state.source = {
    read: () => controls,
    readConfig: () => configInfo(),
    setFeature: async (feature, enabled) => {
      state.calls.push({ method: 'setFeature', value: { feature, enabled } })
      if (state.failFeature) throw state.failFeature
      controls = {
        ...controls,
        features: controls.features.map((item) =>
          item.name === feature ? { ...item, desired: enabled } : item
        ),
      }
      return controls
    },
    setStopped: async (stopped) => {
      state.calls.push({ method: 'setStopped', value: stopped })
      controls = { ...controls, stopped }
      return controls
    },
    setMonitoring: async (enabled) => {
      state.calls.push({ method: 'setMonitoring', value: enabled })
      controls = { ...controls, monitoring: { enabled } }
      return controls
    },
    setSync: async (update) => {
      state.calls.push({ method: 'setSync', value: update })
      controls = { ...controls, sync: update }
      return controls
    },
    updateConfig: async (update) => {
      state.calls.push({ method: 'updateConfig', value: update })
      return configInfo()
    },
    updateRelay: async (update) => {
      state.calls.push({ method: 'updateRelay', value: update })
      return relayResponse(update)
    },
    clearRelay: async () => {
      state.calls.push({ method: 'clearRelay' })
      return relayResponse()
    },
    regenerateRelayRoom: async () => {
      state.calls.push({ method: 'regenerateRelayRoom' })
      return relayResponse({ url: 'wss://relay.example' })
    },
    reloadPushStorage: () => {
      state.calls.push({ method: 'reloadPushStorage' })
      return { available: true, subscriptions: 2 }
    },
    resetPushStorage: () => {
      state.calls.push({ method: 'resetPushStorage' })
      return { available: true, subscriptions: 0 }
    },
    setHistory: async (update) => {
      state.calls.push({ method: 'setHistory', value: update })
      const history = controls.history ?? { enabled: false, archiveSealDays: 30, retentionDays: 0 }
      controls = {
        ...controls,
        history: {
          enabled: update.enabled ?? history.enabled,
          archiveSealDays: update.archiveSealDays ?? history.archiveSealDays,
          retentionDays: update.retentionDays ?? history.retentionDays,
        },
      }
      return controls
    },
  }
  return state
}

function fakeCases(): {
  source: HubCaseSettingsSource
  calls: Array<{ method: string; value?: unknown }>
  failCatalog?: Error
  cases: ClaraHubCasesControl
} {
  const state = {
    calls: [] as Array<{ method: string; value?: unknown }>,
    failCatalog: undefined as Error | undefined,
    cases: baseControls().cases ?? {
      enabled: false,
      target: 'thread' as const,
      adapterId: '',
      provider: '',
      model: '',
      userTurnThreshold: 2,
      assistantMessageInterval: 4,
    },
    source: undefined as unknown as HubCaseSettingsSource,
  }
  state.source = {
    read: () => state.cases,
    update: async (update) => {
      state.calls.push({ method: 'update', value: update })
      state.cases = {
        ...state.cases,
        ...(update.enabled !== undefined ? { enabled: update.enabled } : {}),
        ...(update.target !== undefined ? { target: update.target } : {}),
        ...(update.adapterId !== undefined ? { adapterId: update.adapterId } : {}),
        ...(update.provider !== undefined ? { provider: update.provider } : {}),
        ...(update.model !== undefined ? { model: update.model } : {}),
        ...(update.userTurnThreshold !== undefined
          ? { userTurnThreshold: update.userTurnThreshold }
          : {}),
        ...(update.assistantMessageInterval !== undefined
          ? { assistantMessageInterval: update.assistantMessageInterval }
          : {}),
        ...(update.minSummaryIntervalMs !== undefined
          ? { minSummaryIntervalMs: update.minSummaryIntervalMs }
          : {}),
      }
      return state.cases
    },
    catalog: async (adapterId) => {
      state.calls.push({ method: 'catalog', value: adapterId })
      if (state.failCatalog) throw state.failCatalog
      return {
        adapterId,
        providers: [
          {
            id: 'provider',
            name: 'Provider',
            models: [{ id: 'model', name: 'Model', providerID: 'provider', enabled: true }],
          },
        ],
      }
    },
  }
  return state
}

function createTestApi(extra: Partial<ApiDependencies> = {}) {
  const deps: ApiDependencies = {
    harness: {
      configured: false,
      generation: 1,
      list: () => [],
      listAll: () => [],
      lastError: undefined,
    } as unknown as HarnessManager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => undefined,
    ...extra,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}, authorized = true): Request {
  const headers = new Headers(init.headers)
  if (authorized) headers.set('authorization', AUTH.authorization)
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

function jsonRequest(path: string, method: string, value?: unknown): Request {
  return request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  })
}

async function expectError(
  response: Response,
  status: number,
  code: string
): Promise<Record<string, unknown>> {
  expect(response.status).toBe(status)
  const body = (await response.json()) as { error: Record<string, unknown> }
  expect(body.error.code).toBe(code)
  return body.error
}

describe('Phase 5 hub control API', () => {
  it('reads and updates features, connections, monitoring, and sync', async () => {
    const fake = fakeControls()
    const api = createTestApi({ hubControls: () => fake.source })

    const controls = await api.fetch(request('/v1/controls'))
    expect(controls.status).toBe(200)
    expect(await controls.json()).toMatchObject({ controls: { stopped: false } })

    const feature = await api.fetch(jsonRequest('/v1/features/local', 'PUT', { enabled: false }))
    expect(feature.status).toBe(200)
    expect(await feature.json()).toMatchObject({
      controls: { features: [{ name: 'local', desired: false }] },
    })

    const stopped = await api.fetch(jsonRequest('/v1/agent/stopped', 'PUT', { stopped: true }))
    expect(stopped.status).toBe(200)
    expect(await stopped.json()).toMatchObject({ controls: { stopped: true } })

    const monitoring = await api.fetch(jsonRequest('/v1/monitoring', 'PUT', { enabled: true }))
    expect(monitoring.status).toBe(200)
    expect(await monitoring.json()).toMatchObject({
      controls: { monitoring: { enabled: true } },
    })

    const sync = await api.fetch(
      jsonRequest('/v1/sync', 'PUT', { enabled: false, intervalMs: 60_000 })
    )
    expect(sync.status).toBe(200)
    expect(await sync.json()).toMatchObject({
      controls: { sync: { enabled: false, intervalMs: 60_000 } },
    })
    expect(fake.calls.map((call) => call.method)).toEqual([
      'setFeature',
      'setStopped',
      'setMonitoring',
      'setSync',
    ])
  })

  it('validates control bodies and maps controller failures', async () => {
    const fake = fakeControls()
    fake.failFeature = new PanelControlError(
      409,
      'agent_stopped',
      'Connections are off. Go online before changing features.'
    )
    const api = createTestApi({ hubControls: () => fake.source })

    await expectError(
      await api.fetch(jsonRequest('/v1/features/local', 'PUT', { enabled: 'yes' })),
      400,
      'invalid_body'
    )
    await expectError(
      await api.fetch(jsonRequest('/v1/sync', 'PUT', { enabled: true, intervalMs: 1_000 })),
      400,
      'invalid_body'
    )
    await expectError(
      await api.fetch(jsonRequest('/v1/features/unknown', 'PUT', { enabled: true })),
      400,
      'invalid_body'
    )
    await expectError(
      await api.fetch(
        jsonRequest('/v1/features/local', 'PUT', { enabled: true, padding: 'x'.repeat(9_000) })
      ),
      413,
      'body_too_large'
    )
    const stopped = await api.fetch(jsonRequest('/v1/features/local', 'PUT', { enabled: true }))
    await expectError(stopped, 409, 'agent_stopped')
  })

  it('reads and updates config, relay, and push storage', async () => {
    const fake = fakeControls()
    const api = createTestApi({ hubControls: () => fake.source })

    const config = await api.fetch(request('/v1/config'))
    expect(config.status).toBe(200)
    expect(await config.json()).toMatchObject({ config: { localPort: { value: 8788 } } })

    const updated = await api.fetch(
      jsonRequest('/v1/config', 'PATCH', {
        localAccess: 'custom',
        localBindHost: '127.0.0.1',
        pairingBaseUrl: null,
      })
    )
    expect(updated.status).toBe(200)
    expect(fake.calls.at(-1)).toMatchObject({
      method: 'updateConfig',
      value: { localAccess: 'custom', localBindHost: '127.0.0.1', pairingBaseUrl: null },
    })

    await expectError(await api.fetch(jsonRequest('/v1/config', 'PATCH', {})), 400, 'invalid_body')
    await expectError(
      await api.fetch(jsonRequest('/v1/config', 'PATCH', { extra: true })),
      400,
      'invalid_body'
    )

    const saved = await api.fetch(
      jsonRequest('/v1/relay', 'PUT', { url: 'wss://relay.example', agentToken: 'token' })
    )
    expect(saved.status).toBe(200)
    expect(fake.calls.at(-1)).toMatchObject({
      method: 'updateRelay',
      value: { url: 'wss://relay.example', agentToken: 'token' },
    })
    await expectError(
      await api.fetch(jsonRequest('/v1/relay', 'PUT', { url: 'wss://relay.example', room: 'x' })),
      400,
      'invalid_body'
    )
    const cleared = await api.fetch(request('/v1/relay', { method: 'DELETE' }))
    expect(cleared.status).toBe(200)
    const room = await api.fetch(request('/v1/relay/room', { method: 'POST' }))
    expect(room.status).toBe(200)

    const reload = await api.fetch(request('/v1/push/storage/reload', { method: 'POST' }))
    expect(await reload.json()).toEqual({ storage: { available: true, subscriptions: 2 } })
    const reset = await api.fetch(request('/v1/push/storage/reset', { method: 'POST' }))
    expect(await reset.json()).toEqual({ storage: { available: true, subscriptions: 0 } })
  })

  it('updates history settings and validates policy fields', async () => {
    const fake = fakeControls()
    const api = createTestApi({ hubControls: () => fake.source })

    const current = await api.fetch(request('/v1/history/settings'))
    expect(await current.json()).toMatchObject({
      controls: { history: { enabled: false, archiveSealDays: 30, retentionDays: 0 } },
    })

    const updated = await api.fetch(
      jsonRequest('/v1/history/settings', 'PATCH', {
        enabled: true,
        archiveSealDays: 7,
        retentionDays: 90,
      })
    )
    expect(updated.status).toBe(200)
    expect(await updated.json()).toMatchObject({
      controls: { history: { enabled: true, archiveSealDays: 7, retentionDays: 90 } },
    })
    await expectError(
      await api.fetch(jsonRequest('/v1/history/settings', 'PATCH', { retentionDays: -1 })),
      400,
      'invalid_body'
    )
    await expectError(
      await api.fetch(jsonRequest('/v1/history/settings', 'PATCH', {})),
      400,
      'invalid_body'
    )
  })

  it('reads, merges, and validates Case settings and catalogs', async () => {
    const cases = fakeCases()
    const api = createTestApi({ caseSettings: () => cases.source })

    const current = await api.fetch(request('/v1/cases/settings'))
    expect(await current.json()).toMatchObject({ cases: { target: 'thread', enabled: false } })

    const fixed = await api.fetch(
      jsonRequest('/v1/cases/settings', 'PATCH', {
        enabled: true,
        target: 'fixed',
        adapterId: ' adapter-1 ',
        provider: 'provider',
        model: 'model',
        userTurnThreshold: 3,
      })
    )
    expect(fixed.status).toBe(200)
    expect(await fixed.json()).toMatchObject({
      cases: {
        enabled: true,
        target: 'fixed',
        adapterId: 'adapter-1',
        provider: 'provider',
        model: 'model',
        userTurnThreshold: 3,
      },
    })

    const thread = await api.fetch(jsonRequest('/v1/cases/settings', 'PATCH', { target: 'thread' }))
    expect(thread.status).toBe(200)
    expect(await thread.json()).toMatchObject({
      cases: { target: 'thread', adapterId: '', provider: '', model: '' },
    })

    const missing = await api.fetch(jsonRequest('/v1/cases/settings', 'PATCH', { target: 'fixed' }))
    const error = await expectError(missing, 400, 'invalid_body')
    expect(error.message).toContain('adapterId')

    const catalog = await api.fetch(request('/v1/cases/catalog?adapterId=adapter-1'))
    expect(catalog.status).toBe(200)
    expect(await catalog.json()).toMatchObject({
      adapterId: 'adapter-1',
      providers: [{ id: 'provider', models: [{ id: 'model' }] }],
    })
    await expectError(await api.fetch(request('/v1/cases/catalog')), 400, 'invalid_query')

    cases.failCatalog = new PanelControlError(503, 'adapter_offline', 'offline')
    await expectError(
      await api.fetch(request('/v1/cases/catalog?adapterId=adapter-1')),
      503,
      'adapter_offline'
    )
  })

  it('reports missing optional controls with their legacy unavailable codes', async () => {
    const api = createTestApi()
    await expectError(await api.fetch(request('/v1/controls')), 503, 'controls_unavailable')
    await expectError(await api.fetch(request('/v1/config')), 503, 'controls_unavailable')
    await expectError(await api.fetch(request('/v1/cases/settings')), 503, 'cases_unavailable')
    await expectError(await api.fetch(request('/v1/threads/monitor')), 503, 'threads_unavailable')
  })

  it('monitors threads with legacy query validation and source redaction', async () => {
    const seen: Array<{ query: ClaraThreadMonitorQuery; signal: AbortSignal }> = []
    const monitor: HubThreadMonitorSource = {
      load: async (query, signal) => {
        seen.push({ query, signal: signal ?? new AbortController().signal })
        return {
          generatedAt: now,
          truncated: false,
          harnesses: [
            {
              harnessID: 'h1',
              label: 'Harness',
              kind: 'opencode',
              online: true,
              ok: false,
              code: 'upstream_error',
              message: 'redacted',
              threadCount: 0,
              runningCount: 0,
            },
          ],
          threads: [],
        }
      },
    }
    const api = createTestApi({ threadMonitor: () => monitor })

    const response = await api.fetch(
      request('/v1/threads/monitor?harnessID=h1&running=true&archived=false&q=build&limit=10')
    )
    expect(response.status).toBe(200)
    expect(seen).toHaveLength(1)
    expect(seen[0]?.query).toEqual({
      harnessID: 'h1',
      running: true,
      archived: false,
      q: 'build',
      limit: 10,
    })
    expect(await response.json()).toMatchObject({
      harnesses: [{ code: 'upstream_error', message: 'redacted' }],
    })

    for (const query of ['running=yes', 'archived=1', 'limit=0', 'limit=501', 'harnessID=']) {
      await expectError(
        await api.fetch(request(`/v1/threads/monitor?${query}`)),
        400,
        'invalid_query'
      )
    }
  })

  it('keeps authentication, read-only, setup, and retired route guarantees', async () => {
    const fake = fakeControls()
    const api = createTestApi({ hubControls: () => fake.source })

    await expectError(await api.fetch(request('/v1/controls', {}, false)), 401, 'unauthorized')
    const readonly = request('/v1/features/local', {
      method: 'PUT',
      headers: {
        authorization: AUTH.authorization,
        'x-clara-readonly': '1',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ enabled: true }),
    })
    await expectError(await api.fetch(readonly), 403, 'read_only')

    for (const path of ['/v1/hub-panel', '/v1/hub-panel/features']) {
      await expectError(await api.fetch(request(path)), 404, 'not_found')
    }
    const cloudflare = await api.fetch(jsonRequest('/v1/relay/cloudflare/accounts', 'POST', {}))
    await expectError(cloudflare, 404, 'not_found')
  })
})
