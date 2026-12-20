import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PROTOCOL_VERSION } from '@clara/shared-types'
import {
  livePanelBackendHandoff,
  livePanelRegistration,
  PANEL_BACKEND_TOKEN_HEADER,
} from '@clara/runtime-state'
import type { ApiApp } from '../src/api/context.ts'
import type { PanelAuth } from '../src/panel/auth.ts'
import { startPanelProxyServer, type PanelProxyServer } from '../src/panel/proxy.ts'
import { startPanelBackendServer } from '../src/panel/server.ts'

const dirs: string[] = []
const proxies: PanelProxyServer[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-panel-split-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const proxy of proxies.splice(0)) await proxy.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function fakeAuth(configured = true): PanelAuth {
  return {
    configured: () => configured,
    requiresSetupToken: () => false,
    userForToken: () => undefined,
  } as unknown as PanelAuth
}

function fakeApi(): ApiApp {
  return {
    fetch: async (request) =>
      Response.json({
        path: new URL(request.url).pathname,
        trusted: request.headers.get('x-clara-panel-internal'),
        agent: request.headers.get('x-clara-agent'),
      }),
    openapi: async () => ({}),
  }
}

describe('hub panel backend process boundary', () => {
  it('answers health and forwards only launch-token-authenticated /v1 calls', async () => {
    const dir = tempDir()
    const file = join(dir, 'panel-backend.json')
    const backend = await startPanelBackendServer({
      api: fakeApi(),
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
        bindHost: '127.0.0.1',
        protocol: PROTOCOL_VERSION,
      })

      const missing = await fetch(`${backend.url}v1/status`)
      expect(missing.status).toBe(401)
      expect(await missing.json()).toMatchObject({ error: { code: 'backend_unauthorized' } })

      const forged = await fetch(`${backend.url}v1/status`, {
        headers: { 'x-clara-agent': '1', 'x-clara-panel-internal': '1' },
      })
      expect(forged.status).toBe(401)

      const forwarded = await fetch(`${backend.url}v1/status?x=1`, {
        headers: {
          [PANEL_BACKEND_TOKEN_HEADER]: backend.token,
          'x-clara-agent': '1',
          'x-clara-panel-internal': 'forged',
        },
      })
      expect(forwarded.status).toBe(200)
      expect(await forwarded.json()).toEqual({
        path: '/v1/status',
        trusted: '1',
        agent: null,
      })

      for (const path of ['panel/api/v1/threads', 'panel/api/v1/features', 'panel/api']) {
        const legacy = await fetch(`${backend.url}${path}`, {
          headers: { [PANEL_BACKEND_TOKEN_HEADER]: backend.token },
        })
        expect(legacy.status).toBe(404)
      }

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
        auth: fakeAuth(),
        port: 0,
        host: '0.0.0.0',
        handoffFile: join(dir, 'panel-backend.json'),
      })
    ).rejects.toThrow(/loopback/)
  })
})

describe('public panel proxy process', () => {
  it('serves health and registration, but no legacy panel API', async () => {
    const dir = tempDir()
    const registrationFile = join(dir, 'panel.json')
    const proxy = await startPanelProxyServer({
      port: 0,
      backendHandoffFile: join(dir, 'missing-backend.json'),
      registrationFile,
      version: '2.3.4',
    })
    proxies.push(proxy)

    const health = await fetch(`${proxy.url}health`)
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({
      ok: true,
      service: 'clara-panel',
      version: '2.3.4',
    })
    expect(livePanelRegistration(registrationFile)).toMatchObject({
      schema: 1,
      port: proxy.port,
      version: '2.3.4',
    })
    expect(statSync(registrationFile).mode & 0o777).toBe(0o600)

    for (const method of ['GET', 'POST']) {
      const legacy = await fetch(`${proxy.url}panel/api/v1/threads`, { method })
      expect(legacy.status).toBe(404)
      expect(await legacy.json()).toMatchObject({ error: { code: 'not_found' } })
    }

    const unavailable = await fetch(`${proxy.url}v1/status`)
    expect(unavailable.status).toBe(503)
    expect(await unavailable.json()).toMatchObject({ error: { code: 'panel_unavailable' } })
  })
})
