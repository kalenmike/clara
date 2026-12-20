import { createServer, type IncomingMessage, type Server } from 'node:http'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION } from '@clara/shared-types'
import {
  livePanelBackendHandoff,
  livePanelRegistration,
  PANEL_BACKEND_TOKEN_HEADER,
  writePanelBackendHandoff,
} from '@clara/runtime-state'
import type { PanelAuth } from '../src/panel/auth.ts'
import { startPanelProxyServer, type PanelProxyServer } from '../src/panel/proxy.ts'
import { startPanelBackendServer } from '../src/panel/server.ts'

const dirs: string[] = []
const servers: Server[] = []
const proxies: PanelProxyServer[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-panel-split-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const proxy of proxies.splice(0)) await proxy.close()
  for (const server of servers.splice(0)) await closeServer(server)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function fakeAuth(configured = true): PanelAuth {
  return {
    configured: () => configured,
    requiresSetupToken: () => false,
    userForToken: () => undefined,
    status: () => ({
      authenticated: false,
      setupRequired: !configured,
      setupTokenRequired: false,
      resetPending: false,
    }),
  } as unknown as PanelAuth
}

function listen(server: Server): Promise<number> {
  servers.push(server)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('test server has no TCP address'))
        return
      }
      resolve(address.port)
    })
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })
}

function handoff(dir: string, port: number, token = 'launch-secret', pid = process.pid): string {
  const file = join(dir, 'panel-backend.json')
  writePanelBackendHandoff(
    {
      schema: 1,
      pid,
      host: '127.0.0.1',
      port,
      url: `http://127.0.0.1:${port}/`,
      token,
      startedAt: new Date().toISOString(),
      version: '1.0.0',
    },
    file
  )
  return file
}

describe('hub panel backend process boundary', () => {
  it('keeps backend health open but requires the launch token for the API', async () => {
    const dir = tempDir()
    const file = join(dir, 'panel-backend.json')
    const backend = await startPanelBackendServer({
      source: { snapshot: async () => ({ apiVersion: 1 }) as never },
      auth: fakeAuth(),
      port: 0,
      handoffFile: file,
    })
    try {
      const health = await fetch(`${backend.url}health`)
      expect(health.status).toBe(200)
      expect(await health.json()).toMatchObject({
        ok: true,
        service: 'clara-server',
        version: expect.any(String),
        bindHost: '127.0.0.1',
        protocol: PROTOCOL_VERSION,
      })

      const missing = await fetch(`${backend.url}panel/api/v1/threads`)
      expect(missing.status).toBe(401)
      expect(await missing.json()).toMatchObject({ error: { code: 'backend_unauthorized' } })

      const wrong = await fetch(`${backend.url}panel/api/v1/threads`, {
        headers: { [PANEL_BACKEND_TOKEN_HEADER]: 'not-the-token' },
      })
      expect(wrong.status).toBe(401)

      const apiMissing = await fetch(`${backend.url}v1/panel-auth/status`)
      expect(apiMissing.status).toBe(401)
      expect(await apiMissing.json()).toMatchObject({ error: { code: 'backend_unauthorized' } })

      const forged = await fetch(`${backend.url}v1/panel-auth/status`, {
        headers: { 'x-clara-agent': '1', 'x-clara-panel-internal': '1' },
      })
      expect(forged.status).toBe(401)
      expect(await forged.json()).toMatchObject({ error: { code: 'backend_unauthorized' } })

      const authorized = await fetch(`${backend.url}panel/api/v1/threads`, {
        headers: { [PANEL_BACKEND_TOKEN_HEADER]: backend.token },
      })
      expect(authorized.status).toBe(401)
      expect(await authorized.json()).toMatchObject({ error: { code: 'unauthorized' } })

      const noUi = await fetch(backend.url)
      expect(noUi.status).toBe(404)
      expect(await noUi.json()).toMatchObject({ error: { code: 'not_found' } })

      expect(statSync(file).mode & 0o777).toBe(0o600)
      expect(livePanelBackendHandoff(file)).toMatchObject({
        port: backend.port,
        token: backend.token,
      })
    } finally {
      await backend.close()
    }
    expect(existsSync(file)).toBe(false)
  })

  it('refuses to bind the panel backend outside loopback', async () => {
    const dir = tempDir()
    await expect(
      startPanelBackendServer({
        source: { snapshot: async () => ({ apiVersion: 1 }) as never },
        auth: fakeAuth(),
        port: 0,
        host: '0.0.0.0',
        handoffFile: join(dir, 'panel-backend.json'),
      })
    ).rejects.toThrow(/loopback/)
  })
})

describe('public panel proxy process', () => {
  it('serves its own health and registration while forwarding panel API requests with the token', async () => {
    const dir = tempDir()
    const seen: Array<{
      method: string | undefined
      url: string | undefined
      headers: IncomingMessage['headers']
      body: string
    }> = []
    let releaseSse: (() => void) | undefined
    const sseGate = new Promise<void>((resolve) => {
      releaseSse = resolve
    })
    const backend = createServer((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk: Buffer) => chunks.push(chunk))
      request.on('end', () => {
        const url = request.url ?? '/'
        if (url.startsWith('/panel/api/v1/sse')) {
          response.writeHead(200, {
            'content-type': 'text/event-stream',
            'cache-control': 'no-store',
          })
          response.write('data: one\n\n')
          void sseGate.then(() => {
            response.write('data: two\n\n')
            response.end()
          })
          return
        }
        seen.push({
          method: request.method,
          url,
          headers: request.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        })
        response.writeHead(418, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-test-header': 'preserved',
          allow: 'GET, POST',
          'retry-after': '5',
          'set-cookie': ['clara_panel_login=abc; Path=/; HttpOnly', 'other=1'],
        })
        response.end(JSON.stringify({ ok: true }))
      })
    })
    const backendPort = await listen(backend)
    const handoffFile = handoff(dir, backendPort, 'launch-secret')
    const registrationFile = join(dir, 'panel.json')
    const proxy = await startPanelProxyServer({
      port: 0,
      backendHandoffFile: handoffFile,
      registrationFile,
      version: '2.3.4',
    })
    proxies.push(proxy)

    const health = await fetch(`${proxy.url}health`)
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({
      ok: true,
      service: 'clara-panel',
      pid: process.pid,
      version: '2.3.4',
      host: '127.0.0.1',
      bindHost: '127.0.0.1',
    })

    const registration = livePanelRegistration(registrationFile)
    expect(registration).toMatchObject({
      schema: 1,
      pid: process.pid,
      host: '127.0.0.1',
      port: proxy.port,
      url: proxy.url,
      version: '2.3.4',
    })
    expect(statSync(registrationFile).mode & 0o777).toBe(0o600)

    const forwarded = await fetch(`${proxy.url}panel/api/v1/echo?x=1`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        cookie: 'clara_panel_login=panel-cookie',
        authorization: 'Bearer panel-login',
        'x-clara-panel': '1',
        [PANEL_BACKEND_TOKEN_HEADER]: 'forged-by-client',
      },
      body: JSON.stringify({ hello: 'world' }),
    })
    expect(forwarded.status).toBe(418)
    expect(forwarded.headers.get('content-type')).toContain('application/json')
    expect(forwarded.headers.get('x-test-header')).toBe('preserved')
    expect(forwarded.headers.get('allow')).toBe('GET, POST')
    expect(forwarded.headers.get('retry-after')).toBe('5')
    expect(forwarded.headers.getSetCookie()).toEqual([
      'clara_panel_login=abc; Path=/; HttpOnly',
      'other=1',
    ])
    expect(await forwarded.json()).toEqual({ ok: true })
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({
      method: 'POST',
      url: '/panel/api/v1/echo?x=1',
      body: JSON.stringify({ hello: 'world' }),
    })
    expect(seen[0]?.headers[PANEL_BACKEND_TOKEN_HEADER]).toBe('launch-secret')
    expect(seen[0]?.headers.cookie).toBe('clara_panel_login=panel-cookie')
    expect(seen[0]?.headers.authorization).toBe('Bearer panel-login')
    expect(seen[0]?.headers['x-clara-panel']).toBe('1')

    const sse = await fetch(`${proxy.url}panel/api/v1/sse`)
    expect(sse.status).toBe(200)
    expect(sse.headers.get('content-type')).toBe('text/event-stream')
    const reader = sse.body?.getReader()
    expect(reader).toBeDefined()
    const decoder = new TextDecoder()
    const first = await Promise.race([
      reader!.read(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('SSE first chunk was buffered')), 2_000)
      ),
    ])
    expect(decoder.decode(first.value)).toContain('data: one')
    releaseSse?.()
    let rest = ''
    for (;;) {
      const chunk = await reader!.read()
      if (chunk.done) break
      rest += decoder.decode(chunk.value)
    }
    expect(rest).toContain('data: two')

    await proxy.close()
    expect(existsSync(registrationFile)).toBe(false)
  })

  it('returns panel_unavailable when the backend handoff is missing or unreachable', async () => {
    const dir = tempDir()
    const missingProxy = await startPanelProxyServer({
      port: 0,
      backendHandoffFile: join(dir, 'missing-backend.json'),
      registrationFile: join(dir, 'missing-panel.json'),
    })
    proxies.push(missingProxy)

    const missing = await fetch(`${missingProxy.url}panel/api/v1/echo`)
    expect(missing.status).toBe(503)
    expect(await missing.json()).toMatchObject({ error: { code: 'panel_unavailable' } })
    expect((await fetch(`${missingProxy.url}health`)).status).toBe(200)

    const backend = createServer((_request, response) => response.end('{}'))
    const backendPort = await listen(backend)
    const handoffFile = handoff(dir, backendPort)
    const proxy = await startPanelProxyServer({
      port: 0,
      backendHandoffFile: handoffFile,
      registrationFile: join(dir, 'panel.json'),
    })
    proxies.push(proxy)
    await closeServer(backend)
    servers.splice(servers.indexOf(backend), 1)

    const unreachable = await fetch(`${proxy.url}panel/api/v1/echo`)
    expect(unreachable.status).toBe(503)
    expect(await unreachable.json()).toMatchObject({ error: { code: 'panel_unavailable' } })
    expect((await fetch(`${proxy.url}health`)).status).toBe(200)
  })
})
