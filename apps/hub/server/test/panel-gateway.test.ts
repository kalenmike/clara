import { mkdtempSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CLARA_PANEL_SESSION_HEADER,
  type ClaraHubLogs,
  type ClaraHubStatus,
} from '@clara/api-contract'
import { PANEL_BACKEND_TOKEN_HEADER } from '@clara/runtime-state'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { PanelAuth } from '../src/panel/auth.ts'
import type { PanelDataSource } from '../src/panel/runtime.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'
import { PanelUserStore } from '../src/store/panel-users.ts'
import { startPanelStack, type PanelStack } from './support/panel-stack.ts'

const tempDirs: string[] = []
const stacks: PanelStack[] = []
const databases: ClaraDatabase[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-panel-gateway-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const stack of stacks.splice(0)) await stack.close()
  for (const db of databases.splice(0)) closeDatabase(db)
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const hubStatus: ClaraHubStatus = {
  apiVersion: 21,
  generatedAt: '2026-12-20T00:00:00.000Z',
} as ClaraHubStatus

const hubLogs: ClaraHubLogs = {
  generatedAt: '2026-12-20T00:00:00.000Z',
  events: [],
}

function source(): PanelDataSource {
  return {
    snapshot: async () => ({ apiVersion: 21 }) as never,
    threads: async () => ({
      generatedAt: '2026-12-20T00:00:00.000Z',
      threads: [],
      harnesses: [],
      truncated: false,
    }),
  }
}

type GatewayOptions = {
  configured?: boolean
  secureCookie?: boolean
  onSetupComplete?: () => Promise<void> | void
}

async function startGateway(options: GatewayOptions = {}) {
  const dir = tempDir()
  const db = openDatabase(join(dir, 'clara.db'))
  databases.push(db)
  const auth = new PanelAuth({
    users: new PanelUserStore(db),
    configDir: dir,
    secureCookie: options.secureCookie === true,
  })
  if (options.configured !== false) {
    await auth.createOwner('admin', 'a-long-password')
  }
  const deps: ApiDependencies = {
    harness: {
      configured: false,
      generation: 1,
      list: () => [],
      lastError: undefined,
    } as unknown as HarnessManager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    panelAuth: () => auth,
    hubStatus: () => ({
      status: async () => hubStatus,
      logs: async () => hubLogs,
    }),
    ...(options.onSetupComplete ? { onPanelSetupComplete: options.onSetupComplete } : {}),
    log: () => undefined,
  }
  const api = createApiApp(deps, { token: 'secret' })
  const stack = await startPanelStack({
    dir,
    backend: {
      source: source(),
      auth,
      api,
    },
    proxy: { secureCookie: options.secureCookie === true },
  })
  stacks.push(stack)
  return { stack, auth, dir, db }
}

function cookieFrom(response: Response): string {
  const header = response.headers.get('set-cookie')
  expect(header).toBeTruthy()
  return header!.split(';')[0] ?? ''
}

async function login(
  stack: PanelStack,
  options: { remember?: boolean; password?: string } = {}
): Promise<{ cookie: string; response: Response; body: Record<string, unknown> }> {
  const response = await fetch(`${stack.url}v1/panel-auth/login`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'x-clara-panel': '1',
    },
    body: JSON.stringify({
      username: 'admin',
      password: options.password ?? 'a-long-password',
      ...(options.remember !== undefined ? { remember: options.remember } : {}),
    }),
  })
  const body = (await response.json()) as Record<string, unknown>
  return { cookie: response.ok ? cookieFrom(response) : '', response, body }
}

function rawRequest(
  port: number,
  path: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: string }> {
  return new Promise((resolvePromise, reject) => {
    const request = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers: { host: `127.0.0.1:${port}`, ...headers },
      },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => {
          resolvePromise({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        })
      }
    )
    request.once('error', reject)
    request.end()
  })
}

describe('private hub API host', () => {
  it('requires the launch token and strips forged trust markers', async () => {
    const { stack } = await startGateway()

    const missing = await fetch(`${stack.backendUrl}v1/panel-auth/status`)
    expect(missing.status).toBe(401)
    expect(await missing.json()).toMatchObject({ error: { code: 'backend_unauthorized' } })

    const wrong = await fetch(`${stack.backendUrl}v1/panel-auth/status`, {
      headers: { [PANEL_BACKEND_TOKEN_HEADER]: 'not-the-token' },
    })
    expect(wrong.status).toBe(401)

    const forged = await fetch(`${stack.backendUrl}v1/panel-auth/status`, {
      headers: {
        'x-clara-agent': '1',
        'x-clara-panel-internal': '1',
      },
    })
    expect(forged.status).toBe(401)
    expect(await forged.json()).toMatchObject({ error: { code: 'backend_unauthorized' } })

    const authorized = await fetch(`${stack.backendUrl}v1/panel-auth/status`, {
      headers: {
        [PANEL_BACKEND_TOKEN_HEADER]: stack.backend.token,
        'x-clara-agent': '1',
        'x-clara-panel-internal': '1',
      },
    })
    expect(authorized.status).toBe(200)
    expect(await authorized.json()).toMatchObject({
      authenticated: false,
      setupRequired: false,
    })
  })

  it('blocks private host business routes before setup', async () => {
    const { stack } = await startGateway({ configured: false })

    const blocked = await fetch(`${stack.backendUrl}v1/status`, {
      headers: { [PANEL_BACKEND_TOKEN_HEADER]: stack.backend.token },
    })
    expect(blocked.status).toBe(503)
    expect(await blocked.json()).toMatchObject({ error: { code: 'setup_required' } })

    const status = await fetch(`${stack.backendUrl}v1/panel-auth/status`, {
      headers: { [PANEL_BACKEND_TOKEN_HEADER]: stack.backend.token },
    })
    expect(status.status).toBe(200)
    expect(await status.json()).toMatchObject({ setupRequired: true })
  })
})

describe('public panel BFF', () => {
  it('sets an HttpOnly cookie, strips the raw token, and forwards authenticated requests', async () => {
    const { stack } = await startGateway()

    const anonymous = await fetch(`${stack.url}v1/status`)
    expect(anonymous.status).toBe(401)
    expect(await anonymous.json()).toMatchObject({ error: { code: 'unauthorized' } })

    const missingHeader = await fetch(`${stack.url}v1/panel-auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'a-long-password' }),
    })
    expect(missingHeader.status).toBe(403)
    expect(await missingHeader.json()).toMatchObject({
      error: { code: 'missing_panel_header' },
    })

    const wrongContentType = await fetch(`${stack.url}v1/panel-auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain', 'x-clara-panel': '1' },
      body: JSON.stringify({ username: 'admin', password: 'a-long-password' }),
    })
    expect(wrongContentType.status).toBe(415)
    expect(await wrongContentType.json()).toMatchObject({
      error: { code: 'unsupported_media_type' },
    })

    const loginResult = await login(stack, { remember: true })
    expect(loginResult.response.status).toBe(200)
    expect(loginResult.body).toMatchObject({
      user: { username: 'admin', role: 'superadmin' },
      remember: true,
    })
    expect(loginResult.body.token).toBeUndefined()
    expect(loginResult.body.maxAgeSeconds).toBeUndefined()
    const setCookie = loginResult.response.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('clara_panel_login=')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Strict')
    expect(setCookie).toContain('Path=/')
    expect(setCookie).toContain('Max-Age=7776000')
    expect(setCookie).not.toContain('Secure')

    const status = await fetch(`${stack.url}v1/status`, {
      headers: { cookie: loginResult.cookie },
    })
    expect(status.status).toBe(200)
    expect(await status.json()).toEqual(hubStatus)
    expect(status.headers.get('set-cookie')).toBeNull()

    const tab = await login(stack)
    expect(tab.response.status).toBe(200)
    expect(tab.response.headers.get('set-cookie')).toContain('Max-Age=43200')
  })

  it('adds Secure to the cookie when configured', async () => {
    const { stack } = await startGateway({ secureCookie: true })
    const result = await login(stack, { remember: true })
    expect(result.response.status).toBe(200)
    expect(result.response.headers.get('set-cookie')).toContain('Secure')
  })

  it('allows setup before an owner exists and starts the hub callback', async () => {
    let started = 0
    const { stack } = await startGateway({
      configured: false,
      onSetupComplete: () => {
        started += 1
      },
    })

    const initial = await fetch(`${stack.url}v1/panel-auth/status`)
    expect(initial.status).toBe(200)
    expect(await initial.json()).toMatchObject({
      authenticated: false,
      setupRequired: true,
      setupTokenRequired: false,
    })

    const blocked = await fetch(`${stack.url}v1/status`)
    expect(blocked.status).toBe(503)
    expect(await blocked.json()).toMatchObject({ error: { code: 'setup_required' } })

    const created = await fetch(`${stack.url}v1/panel-auth/setup`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'x-clara-panel': '1',
      },
      body: JSON.stringify({ username: 'owner', password: 'a-long-password' }),
    })
    expect(created.status).toBe(200)
    const body = (await created.json()) as Record<string, unknown>
    expect(body).toMatchObject({ user: { username: 'owner' }, remember: false })
    expect(body.token).toBeUndefined()
    expect(body.maxAgeSeconds).toBeUndefined()
    expect(created.headers.get('set-cookie')).toContain('clara_panel_login=')
    expect(started).toBe(1)
    const cookie = cookieFrom(created)

    const status = await fetch(`${stack.url}v1/status`, { headers: { cookie } })
    expect(status.status).toBe(200)
    expect(await status.json()).toEqual(hubStatus)
  })

  it('rotates the cookie on password change and clears it on logout', async () => {
    const { stack } = await startGateway()
    const first = await login(stack, { remember: true })
    expect(first.response.status).toBe(200)
    const oldCookie = first.cookie

    const changed = await fetch(`${stack.url}v1/panel-auth/password`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'x-clara-panel': '1',
        cookie: oldCookie,
      },
      body: JSON.stringify({
        currentPassword: 'a-long-password',
        newPassword: 'another-long-password',
      }),
    })
    expect(changed.status).toBe(200)
    const changedBody = (await changed.json()) as Record<string, unknown>
    expect(changedBody.token).toBeUndefined()
    expect(changedBody.maxAgeSeconds).toBeUndefined()
    expect(changedBody.remember).toBe(true)
    expect(changed.headers.get('set-cookie')).toContain('Max-Age=7776000')
    const newCookie = cookieFrom(changed)
    expect(newCookie).not.toBe(oldCookie)

    const oldSession = await fetch(`${stack.url}v1/status`, { headers: { cookie: oldCookie } })
    expect(oldSession.status).toBe(401)
    const newSession = await fetch(`${stack.url}v1/status`, { headers: { cookie: newCookie } })
    expect(newSession.status).toBe(200)

    const logoutWithoutHeader = await fetch(`${stack.url}v1/panel-auth/login`, {
      method: 'DELETE',
      headers: { cookie: newCookie },
    })
    expect(logoutWithoutHeader.status).toBe(403)

    const logoutWithoutCookie = await fetch(`${stack.url}v1/panel-auth/login`, {
      method: 'DELETE',
      headers: { 'x-clara-panel': '1' },
    })
    expect(logoutWithoutCookie.status).toBe(401)

    const loggedOut = await fetch(`${stack.url}v1/panel-auth/login`, {
      method: 'DELETE',
      headers: { 'x-clara-panel': '1', cookie: newCookie },
    })
    expect(loggedOut.status).toBe(200)
    expect(await loggedOut.json()).toEqual({ ok: true })
    const cleared = loggedOut.headers.get('set-cookie') ?? ''
    expect(cleared).toContain('clara_panel_login=;')
    expect(cleared).toContain('Max-Age=0')
    const afterLogout = await fetch(`${stack.url}v1/status`, { headers: { cookie: newCookie } })
    expect(afterLogout.status).toBe(401)
  })

  it('guards BFF mutations and rejects forged origins or traversal', async () => {
    const { stack } = await startGateway()
    const loggedIn = await login(stack)
    const cookie = loggedIn.cookie

    const noHeader = await fetch(`${stack.url}v1/status`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    })
    expect(noHeader.status).toBe(403)
    expect(await noHeader.json()).toMatchObject({ error: { code: 'missing_panel_header' } })

    const wrongType = await fetch(`${stack.url}v1/status`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'text/plain', 'x-clara-panel': '1' },
      body: 'x',
    })
    expect(wrongType.status).toBe(415)

    const forgedHost = await rawRequest(stack.port, '/v1/panel-auth/status', {
      host: 'evil.example:8790',
    })
    expect(forgedHost.status).toBe(403)
    const forgedOrigin = await rawRequest(stack.port, '/v1/panel-auth/status', {
      origin: 'https://evil.example',
    })
    expect(forgedOrigin.status).toBe(403)
    const crossSite = await rawRequest(stack.port, '/v1/panel-auth/status', {
      'sec-fetch-site': 'cross-site',
    })
    expect(crossSite.status).toBe(403)

    const traversal = await rawRequest(stack.port, '/v1/%2e%2e%2f%2e%2e%2fhealth')
    expect(traversal.status).toBe(400)
    expect(JSON.parse(traversal.body)).toMatchObject({ error: { code: 'invalid_path' } })
  })

  it('keeps the legacy panel API proxy for unmigrated views', async () => {
    const { stack } = await startGateway()
    const loggedIn = await login(stack)

    const legacy = await fetch(`${stack.url}panel/api/v1/threads`, {
      headers: { cookie: loggedIn.cookie },
    })
    expect(legacy.status).toBe(200)
    expect(await legacy.json()).toMatchObject({ threads: [], harnesses: [] })

    const removed = await fetch(`${stack.url}panel/api/v1/status`, {
      headers: { cookie: loggedIn.cookie },
    })
    expect(removed.status).toBe(404)
  })

  it('forwards a forged session header only from the cookie jar', async () => {
    const { stack } = await startGateway()
    // A forged session header must not authenticate a cookie-less BFF request.
    const forged = await fetch(`${stack.url}v1/status`, {
      headers: { [CLARA_PANEL_SESSION_HEADER]: 'forged-session' },
    })
    expect(forged.status).toBe(401)
  })
})
