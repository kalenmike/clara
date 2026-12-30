import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runCasesCommand } from '../src/commands/cases.ts'
import { runFeaturesCommand } from '../src/commands/features.ts'
import { runHistoryCommand } from '../src/commands/history.ts'
import { runNetworkCommand } from '../src/commands/network.ts'
import { runThreadsCommand } from '../src/commands/threads.ts'
import { runYoloCommand } from '../src/commands/yolo.ts'

type Recorded = {
  method?: string
  url?: string
  authorization?: string
  body?: unknown
}

const original = new Map<string, string | undefined>()
const touched = ['CLARA_API_URL', 'CLARA_API_TOKEN', 'CLARA_RUNTIME_FILE'] as const
const dir = mkdtempSync(join(tmpdir(), 'clara-control-commands-'))
const runtimeFile = join(dir, 'runtime.json')

afterEach(() => {
  for (const name of touched) {
    const value = original.get(name)
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  original.clear()
  rmSync(runtimeFile, { force: true })
})

function remember(): void {
  for (const name of touched) if (!original.has(name)) original.set(name, process.env[name])
}

function useHub(base: string): void {
  remember()
  process.env.CLARA_API_URL = base
  process.env.CLARA_API_TOKEN = 'test-token'
  process.env.CLARA_RUNTIME_FILE = runtimeFile
}

function hubDown(): void {
  remember()
  delete process.env.CLARA_API_URL
  delete process.env.CLARA_API_TOKEN
  process.env.CLARA_RUNTIME_FILE = runtimeFile
}

async function body(request: IncomingMessage): Promise<unknown> {
  let text = ''
  for await (const chunk of request) text += String(chunk)
  return text ? JSON.parse(text) : undefined
}

async function startHub(handler: (entry: Recorded, response: ServerResponse) => void) {
  const requests: Recorded[] = []
  const server = createServer((request, response) => {
    void body(request).then((parsed) => {
      const entry: Recorded = {
        method: request.method,
        url: request.url,
        authorization: request.headers.authorization,
        body: parsed,
      }
      requests.push(entry)
      handler(entry, response)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address() as AddressInfo
  return {
    base: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

function json(response: ServerResponse, value: unknown, status = 200): void {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(value))
}

const config = {
  localHost: { value: '127.0.0.1', source: 'default' },
  localAccess: { value: 'loopback', source: 'default' },
  localBindHost: { value: '', source: 'default' },
  localPort: { value: 8788, source: 'default' },
  relayUrl: { value: null, source: 'none' },
  relayRoom: { value: null, source: 'none' },
  pairingBaseUrl: { value: 'https://clara.example', source: 'default' },
  vapidSubject: { value: 'https://clara.example', source: 'default' },
}

const controls = {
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

describe('Phase 5 CLI hub controls', () => {
  it('reads and changes YOLO through /v1/yolo', async () => {
    const hub = await startHub((entry, response) =>
      json(response, entry.body ?? { enabled: false })
    )
    try {
      useHub(hub.base)
      expect(await runYoloCommand([])).toBe(0)
      expect(await runYoloCommand(['on'])).toBe(0)
      expect(await runYoloCommand(['off', '--json'])).toBe(0)
      await expect(runYoloCommand(['maybe'])).rejects.toThrow(/on or off/)
    } finally {
      await hub.close()
    }
    expect(hub.requests.map(({ method, url, body: sent }) => [method, url, sent])).toEqual([
      ['GET', '/v1/yolo', undefined],
      ['PATCH', '/v1/yolo', { enabled: true }],
      ['PATCH', '/v1/yolo', { enabled: false }],
    ])
  })

  it('routes feature, config, relay, monitoring, and sync through /v1', async () => {
    const hub = await startHub((entry, response) => {
      if (entry.url === '/v1/controls') json(response, { controls })
      else if (entry.url?.startsWith('/v1/features/')) json(response, { controls })
      else if (entry.url === '/v1/config') json(response, { config })
      else if (entry.url?.startsWith('/v1/relay')) json(response, { config })
      else if (entry.url === '/v1/sync' || entry.url?.startsWith('/v1/monitoring')) {
        json(response, { controls })
      } else json(response, { error: { code: 'not_found', message: 'missing' } }, 404)
    })
    try {
      useHub(hub.base)
      expect(await runFeaturesCommand(['harness', 'on'])).toBe(0)
      expect(
        await runNetworkCommand([
          'config',
          'set',
          '--local-access',
          'custom',
          '--bind-host',
          '127.0.0.1',
        ])
      ).toBe(0)
      expect(await runNetworkCommand(['relay', 'set', '--url', 'wss://relay.example'])).toBe(0)
      expect(await runNetworkCommand(['sync', 'off', '--interval', '60'])).toBe(0)
      expect(await runNetworkCommand(['monitoring', 'on'])).toBe(0)
    } finally {
      await hub.close()
    }
    expect(hub.requests.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      'PUT /v1/features/opencode',
      'PATCH /v1/config',
      'PUT /v1/relay',
      'GET /v1/controls',
      'PUT /v1/sync',
      'PUT /v1/monitoring',
    ])
    expect(hub.requests[0]?.body).toEqual({ enabled: true })
    expect(hub.requests[1]?.body).toEqual({ localAccess: 'custom', localBindHost: '127.0.0.1' })
    expect(hub.requests[2]?.body).toEqual({ url: 'wss://relay.example' })
    expect(hub.requests[4]?.body).toEqual({ enabled: false, intervalMs: 60_000 })
  })

  it('covers history, agent Case credentials, and thread monitoring', async () => {
    const hub = await startHub((entry, response) => {
      if (entry.url === '/v1/history/settings' && entry.method === 'GET') {
        json(response, { controls })
      } else if (entry.url === '/v1/history/settings') json(response, { controls })
      else if (entry.url === '/v1/history') json(response, { cleared: 2 })
      else if (entry.url === '/v1/cases/agent-tokens' && entry.method === 'POST') {
        json(response, { id: 'agent-1', token: 'printed-once' })
      } else if (entry.url === '/v1/cases/agent-tokens/agent-1') {
        response.writeHead(204).end()
      } else if (entry.url?.startsWith('/v1/threads/monitor')) {
        json(response, {
          generatedAt: '2026-12-20T00:00:00.000Z',
          threads: [],
          harnesses: [],
          truncated: false,
        })
      } else json(response, { error: { code: 'not_found', message: 'missing' } }, 404)
    })
    try {
      useHub(hub.base)
      expect(await runHistoryCommand(['set', 'on', '--retention-days', '90'])).toBe(0)
      expect(await runHistoryCommand(['clear', '--yes'])).toBe(0)
      expect(
        await runCasesCommand([
          'agent-token',
          'create',
          '--harness',
          'h1',
          '--thread',
          't1',
          '--name',
          'Build',
        ])
      ).toBe(0)
      expect(await runCasesCommand(['agent-token', 'revoke', 'agent-1'])).toBe(0)
      expect(await runThreadsCommand(['--running', '--limit', '25'])).toBe(0)
    } finally {
      await hub.close()
    }
    expect(hub.requests.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      'PATCH /v1/history/settings',
      'DELETE /v1/history',
      'POST /v1/cases/agent-tokens',
      'DELETE /v1/cases/agent-tokens/agent-1',
      'GET /v1/threads/monitor?running=true&limit=25',
    ])
    expect(hub.requests[0]?.body).toEqual({ enabled: true, retentionDays: 90 })
    expect(hub.requests[2]?.body).toEqual({ harnessID: 'h1', threadID: 't1', name: 'Build' })
  })

  it('explains when the hub build lacks Cloudflare deployment', async () => {
    const hub = await startHub((_entry, response) => json(response, { relay: {} }))
    try {
      useHub(hub.base)
      await expect(
        runNetworkCommand(['relay', 'cloudflare', 'accounts', '--json'])
      ).rejects.toThrow(/does not include Cloudflare relay deployment/)
    } finally {
      await hub.close()
    }
    expect(hub.requests.map((entry) => `${entry.method} ${entry.url}`)).toEqual(['GET /v1/status'])
  })

  it('rejects mutations when the hub is down without falling back locally', async () => {
    hubDown()
    await expect(runFeaturesCommand(['local', 'off'])).rejects.toThrow(/hub is not running/i)
    await expect(runNetworkCommand(['online'])).rejects.toThrow(/hub is not running/i)
  })

  it('rejects unknown and conflicting options before calling the hub', async () => {
    const hub = await startHub((_entry, response) =>
      json(response, { error: { code: 'unexpected', message: 'should not be called' } }, 500)
    )
    try {
      useHub(hub.base)
      await expect(
        runNetworkCommand(['config', 'set', '--web-url', 'https://x', '--clear-web-url'])
      ).rejects.toThrow(/mutually exclusive/)
      await expect(runThreadsCommand(['--limit', '0'])).rejects.toThrow(/between 1 and 500/)
      await expect(runCasesCommand(['agent-token', 'create'])).rejects.toThrow(
        /--harness <id> --thread <id> --name <name>/
      )
    } finally {
      await hub.close()
    }
    expect(hub.requests).toHaveLength(0)
  })
})
