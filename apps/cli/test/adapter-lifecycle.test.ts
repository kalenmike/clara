import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PanelHarnessLifecycle } from '@clara/shared-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { waitForAdapterTransition } from '../src/commands/adapter-hub-lifecycle.ts'
import { runAdapters } from '../src/commands/adapters.ts'
import type { LifecycleResult } from '../src/lifecycle/index.ts'
import { buildStatusSnapshot } from '../src/status/snapshot.ts'
import { renderAdaptersDetail } from '../src/status/details.ts'
import { applyColorChoice } from '../src/ui/color.ts'

const mocks = vi.hoisted(() => ({
  startAdapters: vi.fn(),
  stopAdapters: vi.fn(),
  restartAdapters: vi.fn(),
}))

vi.mock('../src/lifecycle/adapters.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lifecycle/adapters.ts')>()
  return {
    ...actual,
    startAdapters: mocks.startAdapters,
    stopAdapters: mocks.stopAdapters,
    restartAdapters: mocks.restartAdapters,
  }
})

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')
const GENERATED_AT = '2026-01-01T00:00:00.000Z'
const roots: string[] = []
const original = new Map<string, string | undefined>()
const touched = [
  'CLARA_ADAPTER_ACTION_DIRECT',
  'CLARA_HOST_ACTION_LOCAL',
  'CLARA_API_URL',
  'CLARA_API_TOKEN',
  'CLARA_API_TOKEN_FILE',
  'CLARA_CONFIG_DIR',
  'CLARA_DATA_DIR',
  'CLARA_CACHE_DIR',
  'CLARA_RUNTIME_FILE',
  'CLARA_ENGINE_URL',
  'CLARA_ORCHESTRATION_URL',
  'CLARA_ENGINE_TOKEN',
  'CLARA_ORCHESTRATION_TOKEN',
] as const

type Recorded = { method?: string; url?: string; authorization?: string }

function setEnv(values: Partial<Record<(typeof touched)[number], string | undefined>>): void {
  for (const name of touched) if (!original.has(name)) original.set(name, process.env[name])
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
}

function isolateEnv(
  values: Partial<Record<(typeof touched)[number], string | undefined>> = {}
): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-adapter-lifecycle-'))
  roots.push(root)
  setEnv({
    CLARA_ADAPTER_ACTION_DIRECT: undefined,
    CLARA_HOST_ACTION_LOCAL: undefined,
    CLARA_API_URL: undefined,
    CLARA_API_TOKEN: undefined,
    CLARA_API_TOKEN_FILE: undefined,
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
    CLARA_RUNTIME_FILE: join(root, 'runtime.json'),
    CLARA_ENGINE_URL: 'http://127.0.0.1:1',
    CLARA_ORCHESTRATION_URL: undefined,
    CLARA_ENGINE_TOKEN: undefined,
    CLARA_ORCHESTRATION_TOKEN: undefined,
    ...values,
  })
  return root
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  let text = ''
  for await (const chunk of req) text += String(chunk)
  return text ? JSON.parse(text) : undefined
}

async function startHub(handler: (record: Recorded, res: ServerResponse) => void): Promise<{
  base: string
  requests: Recorded[]
  close: () => Promise<void>
}> {
  const requests: Recorded[] = []
  const server = createServer(async (req, res) => {
    const record: Recorded = {
      method: req.method,
      url: req.url,
      ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
    }
    requests.push(record)
    await readBody(req)
    handler(record, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    base,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

function json(res: ServerResponse, value: unknown, status = 200): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(value))
}

function capture(): { logs: string[]; errors: string[]; restore: () => void } {
  const logs: string[] = []
  const errors: string[] = []
  const log = vi.spyOn(console, 'log').mockImplementation((...parts) => {
    logs.push(parts.map(String).join(' '))
  })
  const error = vi.spyOn(console, 'error').mockImplementation((...parts) => {
    errors.push(parts.map(String).join(' '))
  })
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  return {
    logs,
    errors,
    restore: () => {
      log.mockRestore()
      error.mockRestore()
      write.mockRestore()
    },
  }
}

function lifecycle(
  state: PanelHarnessLifecycle['state'],
  overrides: Partial<PanelHarnessLifecycle> = {}
): PanelHarnessLifecycle {
  return {
    state,
    desired: state === 'offline' ? 'stopped' : 'running',
    since: GENERATED_AT,
    ...overrides,
  }
}

function snapshotWith(
  adapters: Array<{
    kind: string
    state?: 'running' | 'stopped' | 'unknown'
    lifecycle?: PanelHarnessLifecycle
  }>
) {
  return buildStatusSnapshot({
    version: '1.0.0',
    generatedAt: GENERATED_AT,
    services: [
      {
        name: 'hub',
        desired: true,
        state: 'running',
        url: 'http://127.0.0.1:8788',
        port: 8788,
      },
    ],
    devices: [],
    adapters: adapters.map((adapter) => ({
      key: adapter.kind,
      kind: adapter.kind,
      device: 'hub',
      runtime: 'host',
      state: adapter.state ?? 'running',
      expectedVersion: '1.0.0',
      version: '1.0.0',
      ...(adapter.lifecycle ? { lifecycle: adapter.lifecycle } : {}),
    })),
  })
}

function result(
  action: LifecycleResult['action'],
  scope: LifecycleResult['scope'] = 'adapters'
): LifecycleResult {
  return {
    action,
    scope,
    ok: true,
    code: 0,
    items: [],
    failures: [],
    survivors: [],
  }
}

beforeEach(() => {
  applyColorChoice('never')
  vi.clearAllMocks()
  mocks.startAdapters.mockResolvedValue(result('start'))
  mocks.stopAdapters.mockResolvedValue(result('stop'))
  mocks.restartAdapters.mockResolvedValue(result('restart'))
})

afterEach(() => {
  applyColorChoice('never')
  vi.restoreAllMocks()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const [name, value] of original) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  original.clear()
})

describe('adapter lifecycle status rendering', () => {
  it('shows consistent lifecycle labels and expanded reason, message, and deadline', () => {
    const snapshot = snapshotWith([
      { kind: 'opencode', lifecycle: lifecycle('online') },
      { kind: 'claude', lifecycle: lifecycle('offline') },
      {
        kind: 'pi',
        lifecycle: lifecycle('starting', {
          deadlineAt: '2026-01-01T00:01:30.000Z',
        }),
      },
      {
        kind: 'antigravity',
        lifecycle: lifecycle('stopping', {
          deadlineAt: '2026-01-01T00:02:00.000Z',
        }),
      },
      {
        kind: 'codex',
        lifecycle: lifecycle('error', {
          reason: 'start_failed',
          message: 'The start command failed.',
        }),
      },
    ])

    const text = renderAdaptersDetail(snapshot)
    expect(text).toContain('Online')
    expect(text).toContain('Offline')
    expect(text).toContain('Starting')
    expect(text).toContain('Stopping')
    expect(text).toContain('Error')
    expect(text).toContain('opencode')
    expect(text).toContain('hub')
    expect(text).toContain('start_failed')
    expect(text).toContain('The start command failed.')
    expect(text).toContain('waiting until 2026-01-01T00:01:30.000Z')
    expect(text).toContain('waiting until 2026-01-01T00:02:00.000Z')
  })

  it('colors Error red and keeps it identifiable without colour; Offline stays neutral', () => {
    const mixed = snapshotWith([
      { kind: 'opencode', lifecycle: lifecycle('online') },
      {
        kind: 'claude',
        lifecycle: lifecycle('error', {
          reason: 'connection_lost',
          message: 'The adapter disconnected.',
        }),
      },
    ])

    applyColorChoice('never')
    const plain = renderAdaptersDetail(mixed)
    expect(plain).not.toMatch(ANSI)
    expect(plain).toContain('Error')

    applyColorChoice('always')
    const colored = renderAdaptersDetail(mixed)
    const errorLine = colored.split('\n').find((line) => line.includes('Error')) ?? ''
    expect(errorLine).toContain('\u001b[31m')
    expect(errorLine.replace(ANSI, '')).toContain('Error')

    const offline = snapshotWith([{ kind: 'claude', lifecycle: lifecycle('offline') }])
    const offlineColored = renderAdaptersDetail(offline)
    expect(offlineColored).toContain('Offline')
    expect(offlineColored).not.toMatch(new RegExp(`${String.fromCharCode(27)}\\[3[123]m`))
  })

  it('does not label local fallback state as an authoritative lifecycle', () => {
    const snapshot = snapshotWith([{ kind: 'opencode', state: 'stopped' }])
    const text = renderAdaptersDetail(snapshot)
    expect(text).toContain('stopped')
    expect(text).not.toContain('Offline')
    expect(text).not.toContain('Online')
    expect(snapshot.adapters[0]?.lifecycle).toBeUndefined()
  })

  it('carries lifecycle state and reason through adapters status --json', async () => {
    const hub = await startHub((record, res) => {
      if (record.url === '/v1/status') {
        return json(res, {
          apiVersion: 1,
          generatedAt: GENERATED_AT,
          harnesses: [
            {
              id: 'harness-1',
              harnessId: 'harness-id-1',
              kind: 'opencode',
              label: 'OpenCode',
              transport: 'local',
              online: false,
              lifecycle: lifecycle('error', {
                reason: 'start_timeout',
                message: 'The adapter did not connect in time.',
              }),
              host: { hostname: 'hub' },
              requiredProtocolVersion: 2,
              outdated: false,
              credentialConfigured: true,
              createdAt: GENERATED_AT,
              updatedAt: GENERATED_AT,
            },
          ],
          clients: [],
          devices: [],
          traffic: { enabled: false },
        })
      }
      res.writeHead(404).end()
    })
    isolateEnv({
      CLARA_API_URL: hub.base,
      CLARA_API_TOKEN: 'hub-token',
    })
    const output = capture()
    try {
      expect(await runAdapters(['status', '--json'])).toBe(0)
      const snapshot = JSON.parse(output.logs.join('\n')) as {
        adapters: Array<{ kind: string; lifecycle?: PanelHarnessLifecycle }>
        pairedAdapters: Array<{ kind: string; lifecycle?: PanelHarnessLifecycle }>
      }
      expect(snapshot.adapters[0]?.lifecycle).toMatchObject({
        state: 'error',
        desired: 'running',
        reason: 'start_timeout',
        message: 'The adapter did not connect in time.',
      })
      expect(snapshot.pairedAdapters[0]?.lifecycle).toMatchObject({
        state: 'error',
        reason: 'start_timeout',
      })
    } finally {
      output.restore()
      await hub.close()
    }
  })
})

describe('adapter lifecycle hub routing', () => {
  it('posts the action, polls status until Online, and reports the settled outcome', async () => {
    let statusCalls = 0
    const hub = await startHub((record, res) => {
      if (record.method === 'POST' && record.url === '/v1/adapters/opencode/start') {
        return json(res, { ok: true })
      }
      if (record.method === 'GET' && record.url === '/v1/status') {
        statusCalls += 1
        return json(res, {
          harnesses: [
            {
              kind: 'opencode',
              lifecycle:
                statusCalls === 1
                  ? lifecycle('starting', {
                      deadlineAt: new Date(Date.now() + 5_000).toISOString(),
                    })
                  : lifecycle('online'),
            },
          ],
        })
      }
      res.writeHead(404).end()
    })
    isolateEnv({
      CLARA_API_URL: hub.base,
      CLARA_API_TOKEN: 'hub-token',
    })
    const output = capture()
    try {
      expect(await runAdapters(['opencode', 'start'])).toBe(0)
      expect(hub.requests).toEqual([
        {
          method: 'POST',
          url: '/v1/adapters/opencode/start',
          authorization: 'Bearer hub-token',
        },
        { method: 'GET', url: '/v1/status', authorization: 'Bearer hub-token' },
        { method: 'GET', url: '/v1/status', authorization: 'Bearer hub-token' },
      ])
      expect(statusCalls).toBe(2)
      expect(output.logs.join('\n')).toContain('Online')
      expect(output.errors).toEqual([])
      expect(mocks.startAdapters).not.toHaveBeenCalled()
    } finally {
      output.restore()
      await hub.close()
    }
  })

  it('reports an Error lifecycle with its reason and message', async () => {
    const hub = await startHub((record, res) => {
      if (record.method === 'POST' && record.url === '/v1/adapters/opencode/start') {
        return json(res, { ok: true })
      }
      if (record.method === 'GET' && record.url === '/v1/status') {
        return json(res, {
          harnesses: [
            {
              kind: 'opencode',
              lifecycle: lifecycle('error', {
                reason: 'start_failed',
                message: 'The start command failed.',
              }),
            },
          ],
        })
      }
      res.writeHead(404).end()
    })
    isolateEnv({
      CLARA_API_URL: hub.base,
      CLARA_API_TOKEN: 'hub-token',
    })
    const output = capture()
    try {
      expect(await runAdapters(['opencode', 'start'])).toBe(1)
      const errors = output.errors.join('\n')
      expect(errors).toContain('Error')
      expect(errors).toContain('start_failed')
      expect(errors).toContain('The start command failed.')
      expect(mocks.startAdapters).not.toHaveBeenCalled()
    } finally {
      output.restore()
      await hub.close()
    }
  })

  it('routes stop through the hub lifecycle and reports Offline', async () => {
    const hub = await startHub((record, res) => {
      if (record.method === 'POST' && record.url === '/v1/adapters/opencode/stop') {
        return json(res, { ok: true })
      }
      if (record.method === 'GET' && record.url === '/v1/status') {
        return json(res, {
          harnesses: [
            {
              kind: 'opencode',
              lifecycle: lifecycle('offline', { desired: 'stopped' }),
            },
          ],
        })
      }
      res.writeHead(404).end()
    })
    isolateEnv({
      CLARA_API_URL: hub.base,
      CLARA_API_TOKEN: 'hub-token',
    })
    const output = capture()
    try {
      expect(await runAdapters(['opencode', 'stop'])).toBe(0)
      expect(hub.requests.map((request) => request.url)).toEqual([
        '/v1/adapters/opencode/stop',
        '/v1/status',
      ])
      expect(output.logs.join('\n')).toContain('Offline')
      expect(mocks.stopAdapters).not.toHaveBeenCalled()
    } finally {
      output.restore()
      await hub.close()
    }
  })

  it('runs restart through hub stop then start intent when the hub is reachable', async () => {
    let desired: 'running' | 'stopped' = 'running'
    const hub = await startHub((record, res) => {
      if (record.method === 'POST' && record.url === '/v1/adapters/opencode/stop') {
        desired = 'stopped'
        return json(res, { ok: true })
      }
      if (record.method === 'POST' && record.url === '/v1/adapters/opencode/start') {
        desired = 'running'
        return json(res, { ok: true })
      }
      if (record.method === 'GET' && record.url === '/v1/status') {
        return json(res, {
          harnesses: [
            {
              kind: 'opencode',
              lifecycle: lifecycle(desired === 'running' ? 'online' : 'offline', { desired }),
            },
          ],
        })
      }
      res.writeHead(404).end()
    })
    isolateEnv({
      CLARA_API_URL: hub.base,
      CLARA_API_TOKEN: 'hub-token',
    })
    const output = capture()
    try {
      expect(await runAdapters(['opencode', 'restart'])).toBe(0)
      expect(hub.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
        'POST /v1/adapters/opencode/stop',
        'GET /v1/status',
        'POST /v1/adapters/opencode/start',
        'GET /v1/status',
      ])
      expect(output.logs.join('\n')).toContain('Online')
      expect(mocks.restartAdapters).not.toHaveBeenCalled()
    } finally {
      output.restore()
      await hub.close()
    }
  })

  it('runs the local lifecycle directly in the hub-dispatched child', async () => {
    const hub = await startHub((_record, res) => json(res, { ok: true }))
    isolateEnv({
      CLARA_API_URL: hub.base,
      CLARA_API_TOKEN: 'hub-token',
      CLARA_ADAPTER_ACTION_DIRECT: '1',
      CLARA_HOST_ACTION_LOCAL: '1',
    })
    const output = capture()
    try {
      expect(await runAdapters(['opencode', 'start'])).toBe(0)
      expect(mocks.startAdapters).toHaveBeenCalledWith(
        expect.objectContaining({ kinds: ['opencode'] })
      )
      expect(hub.requests).toEqual([])
    } finally {
      output.restore()
      await hub.close()
    }
  })

  it('falls back to the local lifecycle when the hub is unreachable', async () => {
    isolateEnv({
      CLARA_API_URL: 'http://127.0.0.1:1',
      CLARA_API_TOKEN: 'hub-token',
    })
    const output = capture()
    try {
      expect(await runAdapters(['opencode', 'stop'])).toBe(0)
      expect(mocks.stopAdapters).toHaveBeenCalledWith(
        expect.objectContaining({ kinds: ['opencode'] })
      )
    } finally {
      output.restore()
    }
  })

  it('keeps global stop as maintenance without recording hub lifecycle intent', async () => {
    const hub = await startHub((_record, res) => json(res, { ok: true }))
    isolateEnv({
      CLARA_API_URL: hub.base,
      CLARA_API_TOKEN: 'hub-token',
    })
    const output = capture()
    try {
      expect(await runAdapters(['stop'])).toBe(0)
      expect(mocks.stopAdapters).toHaveBeenCalledWith(
        expect.not.objectContaining({ kinds: expect.anything() })
      )
      expect(hub.requests).toEqual([])
    } finally {
      output.restore()
      await hub.close()
    }
  })

  it('times out when a transitional lifecycle passes its deadline', async () => {
    let clock = 0
    const outcome = await waitForAdapterTransition(
      'opencode',
      'start',
      async () => ({
        harnesses: [
          {
            kind: 'opencode',
            lifecycle: lifecycle('starting', {
              deadlineAt: new Date(1_000).toISOString(),
            }),
          },
        ],
      }),
      {
        now: () => clock,
        sleep: async (ms) => {
          clock += ms
        },
        pollMs: 250,
      }
    )
    expect(outcome).toMatchObject({
      status: 'timeout',
      lifecycle: { state: 'starting' },
    })
  })
})
