import { mkdtempSync, rmSync } from 'node:fs'
import { createServer as createHttpServer, type AddressInfo } from 'node:http'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { issueAdapterPairing } from '../src/adapters/pairing.ts'
import { runAdapters } from '../src/commands/adapters.ts'

function pairingResponse(wsUrl: string, transport: 'local' | 'relay' | 'docker' = 'local') {
  return {
    pairing: {
      id: 'pairing-1',
      kind: 'opencode',
      label: 'OpenCode',
      transport,
      code: 'clara-harness1_code',
      wsUrl,
      room: transport === 'relay' ? 'relay-room' : 'local',
      fingerprint: 'fingerprint',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      createdAt: new Date().toISOString(),
    },
    deepLink: 'clara://pair',
  }
}

function fakeHubFetch(wsUrl: string) {
  const requests: Array<{
    method: string
    url: string
    authorization: string | null
    body: string
  }> = []
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    requests.push({
      method: request.method,
      url: request.url,
      authorization: request.headers.get('authorization'),
      body: await request.text(),
    })
    return new Response(JSON.stringify(pairingResponse(wsUrl)), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  return { fetch: fetchImpl as typeof globalThis.fetch, requests }
}

function hubEnv(url = 'http://127.0.0.1:9999') {
  return { CLARA_API_URL: url, CLARA_API_TOKEN: 'hub-token' }
}

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (typeof address === 'string' || !address) throw new Error('The probe did not bind')
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return address.port
}

async function listening(): Promise<{ server: Server; port: number }> {
  const server = createServer((socket) => socket.destroy())
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (typeof address === 'string' || !address) throw new Error('The probe did not bind')
  return { server, port: address.port }
}

describe('adapter pairing hub API', () => {
  it('requests a pairing from POST /v1/harness/pairings', async () => {
    const { server, port } = await listening()
    const wsUrl = `ws://127.0.0.1:${port}/ws`
    const fake = fakeHubFetch(wsUrl)
    try {
      const pairing = await issueAdapterPairing('opencode', 'local', {
        env: hubEnv(),
        fetch: fake.fetch,
        wsUrl,
      })
      expect(pairing.code).toBe('clara-harness1_code')
      expect(fake.requests).toHaveLength(1)
      expect(fake.requests[0]).toMatchObject({
        method: 'POST',
        url: 'http://127.0.0.1:9999/v1/harness/pairings',
        authorization: 'Bearer hub-token',
      })
      expect(JSON.parse(fake.requests[0]!.body)).toEqual({
        kind: 'opencode',
        transport: 'local',
        wsUrl,
      })
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('fails before installing when the local hub port is closed', async () => {
    const port = await freePort()
    const fake = fakeHubFetch(`ws://127.0.0.1:${port}/ws`)
    await expect(
      issueAdapterPairing('opencode', 'local', { env: hubEnv(), fetch: fake.fetch })
    ).rejects.toThrow(`The hub is not answering at ws://127.0.0.1:${port}/ws`)
  })

  it('accepts a reachable local hub port', async () => {
    const { server, port } = await listening()
    try {
      const fake = fakeHubFetch(`ws://127.0.0.1:${port}/ws`)
      const pairing = await issueAdapterPairing('opencode', 'local', {
        env: hubEnv(),
        fetch: fake.fetch,
      })
      expect(pairing.code).toBe('clara-harness1_code')
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('skips the local reachability preflight for relay pairings', async () => {
    const port = await freePort()
    const fake = fakeHubFetch(`ws://127.0.0.1:${port}/ws`)
    const pairing = await issueAdapterPairing('opencode', 'relay', {
      env: hubEnv(),
      fetch: fake.fetch,
    })
    expect(pairing.code).toBe('clara-harness1_code')
    expect(JSON.parse(fake.requests[0]!.body)).toMatchObject({
      kind: 'opencode',
      transport: 'relay',
    })
  })

  it('fails clearly when the hub is not running', async () => {
    await expect(
      issueAdapterPairing('opencode', 'local', {
        env: { CLARA_RUNTIME_FILE: '/nonexistent/clara-runtime.json' },
      })
    ).rejects.toThrow('The hub is not running. Start it with `clara start hub`, then try again.')
  })
})

const roots: string[] = []
const savedEnv = new Map<string, string | undefined>()

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const [name, value] of savedEnv) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  savedEnv.clear()
})

function isolateProcessEnv(): void {
  for (const name of [
    'CLARA_CONFIG_DIR',
    'CLARA_DATA_DIR',
    'CLARA_CACHE_DIR',
    'CLARA_RUNTIME_FILE',
    'CLARA_API_URL',
    'CLARA_API_TOKEN',
  ]) {
    if (!savedEnv.has(name)) savedEnv.set(name, process.env[name])
  }
  const root = mkdtempSync(join(tmpdir(), 'clara-adapters-pair-'))
  roots.push(root)
  process.env.CLARA_CONFIG_DIR = join(root, 'config')
  process.env.CLARA_DATA_DIR = join(root, 'data')
  process.env.CLARA_CACHE_DIR = join(root, 'cache')
  process.env.CLARA_RUNTIME_FILE = join(root, 'runtime.json')
}

function capture(): { logs: string[]; restore: () => void } {
  const logs: string[] = []
  const originalLog = console.log
  console.log = (...parts: unknown[]) => logs.push(parts.map(String).join(' '))
  return {
    logs,
    restore: () => {
      console.log = originalLog
    },
  }
}

describe('adapters pair command', () => {
  it('issues and cancels adapter pairings through the hub API', async () => {
    isolateProcessEnv()
    const requests: Array<{
      method?: string
      url?: string
      authorization?: string
      body?: string
    }> = []
    const server = createHttpServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8')
        requests.push({
          method: req.method,
          url: req.url,
          ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
          ...(body ? { body } : {}),
        })
        res.setHeader('content-type', 'application/json')
        if (req.method === 'POST' && req.url === '/v1/harness/pairings') {
          res.end(JSON.stringify(pairingResponse('ws://127.0.0.1:1/ws', 'relay')))
          return
        }
        if (req.method === 'DELETE' && req.url === '/v1/harness/pairings/pairing-1') {
          res.end(JSON.stringify({ ok: true }))
          return
        }
        res.statusCode = 404
        res.end(JSON.stringify({ error: { code: 'not_found', message: 'missing' } }))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    process.env.CLARA_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    process.env.CLARA_API_TOKEN = 'hub-token'
    const captured = capture()
    try {
      expect(
        await runAdapters(['pair', '--harness', 'opencode', '--transport', 'relay', '--json'])
      ).toBe(0)
      expect(JSON.parse(captured.logs.join('\n'))).toMatchObject({
        code: 'clara-harness1_code',
        kind: 'opencode',
        transport: 'relay',
      })
      expect(requests[0]).toMatchObject({
        method: 'POST',
        url: '/v1/harness/pairings',
        authorization: 'Bearer hub-token',
      })
      expect(JSON.parse(requests[0]!.body!)).toEqual({
        kind: 'opencode',
        transport: 'relay',
      })

      captured.logs.length = 0
      expect(await runAdapters(['pair', '--cancel', 'pairing-1', '--json'])).toBe(0)
      expect(JSON.parse(captured.logs.join('\n'))).toEqual({ ok: true })
      expect(requests[1]).toMatchObject({
        method: 'DELETE',
        url: '/v1/harness/pairings/pairing-1',
        authorization: 'Bearer hub-token',
      })
    } finally {
      captured.restore()
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('validates pair targets, cancel options, and incompatible flags', async () => {
    isolateProcessEnv()
    await expect(runAdapters(['pair', '--cancel'])).rejects.toThrow('--cancel needs a value')
    await expect(runAdapters(['pair', '--cancel', 'pairing-1', 'opencode'])).rejects.toThrow(
      'clara adapters pair --cancel does not accept a target'
    )
    await expect(
      runAdapters(['pair', '--cancel', 'pairing-1', '--transport', 'relay'])
    ).rejects.toThrow('--cancel cannot be combined')
    await expect(runAdapters(['pair'])).rejects.toThrow('usage: clara adapters pair')
    await expect(runAdapters(['pair', 'opencode', 'claude'])).rejects.toThrow(
      'clara adapters pair accepts one <kind>'
    )
    await expect(runAdapters(['pair', 'opencode', '--harness', 'claude'])).rejects.toThrow(
      'conflicting adapter kind'
    )
  })
})
