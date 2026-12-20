import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CLARA_PANEL_SESSION_HEADER,
  claraPanelAuthStatusSchema,
  claraPanelLoginResultSchema,
  claraPanelLogoutResultSchema,
} from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { PanelAuth } from '../src/panel/auth.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'
import { PanelUserStore } from '../src/store/panel-users.ts'

let dir: string
let db: ClaraDatabase
let users: PanelUserStore
let auth: PanelAuth

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-panel-auth-api-'))
  db = openDatabase(join(dir, 'clara.db'))
  users = new PanelUserStore(db)
  auth = new PanelAuth({ users, configDir: dir })
})

afterEach(() => {
  delete process.env.CLARA_ADMIN_SETUP_TOKEN
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

function fakeHarness(): HarnessManager {
  return {
    configured: false,
    generation: 1,
    list: () => [],
    lastError: undefined,
  } as unknown as HarnessManager
}

function createTestApi(extra: Partial<ApiDependencies> = {}) {
  const deps: ApiDependencies = {
    harness: fakeHarness(),
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    panelAuth: () => auth,
    log: () => undefined,
    ...extra,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}, options: { auth?: boolean } = {}): Request {
  const headers = new Headers(init.headers)
  if (options.auth !== false && !headers.has('authorization') && !headers.has('x-clara-agent')) {
    headers.set('authorization', 'Bearer secret')
  }
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value)
}

describe('panel auth API', () => {
  it('blocks business routes until setup completes and starts the hub callback', async () => {
    let started = 0
    const api = createTestApi({
      onPanelSetupComplete: () => {
        started += 1
      },
    })

    const before = await api.fetch(request('/v1/panel-auth/status'))
    expect(before.status).toBe(200)
    expect(claraPanelAuthStatusSchema.parse(await before.json())).toEqual({
      authenticated: false,
      setupRequired: true,
      setupTokenRequired: false,
      resetPending: false,
    })

    const blocked = await api.fetch(request('/v1/info'))
    expect(blocked.status).toBe(503)
    expect(await blocked.json()).toMatchObject({ error: { code: 'setup_required' } })

    const health = await api.fetch(request('/health'))
    expect(health.status).toBe(200)

    const created = await api.fetch(
      request('/v1/panel-auth/setup', {
        method: 'POST',
        body: jsonBody({ username: 'owner', password: 'a-long-password' }),
      })
    )
    expect(created.status).toBe(200)
    expect(created.headers.get('set-cookie')).toBeNull()
    const login = claraPanelLoginResultSchema.parse(await created.json())
    expect(login).toMatchObject({
      user: { username: 'owner', role: 'superadmin' },
      maxAgeSeconds: 43_200,
      remember: false,
    })
    expect(login.token).toBeTruthy()
    expect(started).toBe(1)

    const allowed = await api.fetch(request('/v1/info'))
    expect(allowed.status).toBe(200)

    const status = await api.fetch(
      request('/v1/panel-auth/status', {
        headers: { [CLARA_PANEL_SESSION_HEADER]: login.token },
      })
    )
    expect(await status.json()).toMatchObject({
      authenticated: true,
      user: { username: 'owner', role: 'superadmin' },
    })

    const second = await api.fetch(
      request('/v1/panel-auth/setup', {
        method: 'POST',
        body: jsonBody({ username: 'other', password: 'another-long-password' }),
      })
    )
    expect(second.status).toBe(409)
    expect(await second.json()).toMatchObject({ error: { code: 'already_configured' } })
  })

  it('requires a host setup token when one is configured', async () => {
    process.env.CLARA_ADMIN_SETUP_TOKEN = 'host-supplied-setup-token'
    expect(auth.ensureSetupToken()).toMatchObject({ fromEnv: true })
    const api = createTestApi()

    const status = await api.fetch(request('/v1/panel-auth/status'))
    expect(await status.json()).toMatchObject({
      authenticated: false,
      setupRequired: true,
      setupTokenRequired: true,
    })

    const missing = await api.fetch(
      request('/v1/panel-auth/setup', {
        method: 'POST',
        body: jsonBody({ username: 'admin', password: 'a-long-password' }),
      })
    )
    expect(missing.status).toBe(401)
    expect(await missing.json()).toMatchObject({ error: { code: 'setup_token_invalid' } })

    const wrong = await api.fetch(
      request('/v1/panel-auth/setup', {
        method: 'POST',
        body: jsonBody({
          token: 'wrong-token',
          username: 'admin',
          password: 'a-long-password',
        }),
      })
    )
    expect(wrong.status).toBe(401)

    const created = await api.fetch(
      request('/v1/panel-auth/setup', {
        method: 'POST',
        body: jsonBody({
          token: 'host-supplied-setup-token',
          username: 'admin',
          password: 'a-long-password',
          remember: true,
        }),
      })
    )
    expect(created.status).toBe(200)
    expect(claraPanelLoginResultSchema.parse(await created.json())).toMatchObject({
      remember: true,
      maxAgeSeconds: 7_776_000,
    })
  })

  it('logs in with remember lifetimes and returns session status', async () => {
    await auth.createOwner('admin', 'a-long-password')
    const api = createTestApi()

    const remembered = await api.fetch(
      request('/v1/panel-auth/login', {
        method: 'POST',
        body: jsonBody({ username: 'admin', password: 'a-long-password', remember: true }),
      })
    )
    expect(remembered.status).toBe(200)
    expect(remembered.headers.get('set-cookie')).toBeNull()
    const rememberedResult = claraPanelLoginResultSchema.parse(await remembered.json())
    expect(rememberedResult).toMatchObject({
      user: { username: 'admin', role: 'superadmin' },
      remember: true,
      maxAgeSeconds: 7_776_000,
    })

    const tab = await api.fetch(
      request('/v1/panel-auth/login', {
        method: 'POST',
        body: jsonBody({ username: 'admin', password: 'a-long-password' }),
      })
    )
    expect(tab.status).toBe(200)
    const tabResult = claraPanelLoginResultSchema.parse(await tab.json())
    expect(tabResult).toMatchObject({ remember: false, maxAgeSeconds: 43_200 })
    expect(tabResult.token).not.toBe(rememberedResult.token)

    const status = await api.fetch(
      request('/v1/panel-auth/status', {
        headers: { [CLARA_PANEL_SESSION_HEADER]: tabResult.token },
      })
    )
    expect(claraPanelAuthStatusSchema.parse(await status.json())).toMatchObject({
      authenticated: true,
      user: { username: 'admin', role: 'superadmin' },
    })
  })

  it('rate limits repeated login failures and returns Retry-After', async () => {
    await auth.createOwner('admin', 'a-long-password')
    const api = createTestApi()

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await api.fetch(
        request('/v1/panel-auth/login', {
          method: 'POST',
          body: jsonBody({ username: 'admin', password: 'not-the-password' }),
        })
      )
      expect(failed.status).toBe(401)
      expect(await failed.json()).toMatchObject({ error: { code: 'invalid_credentials' } })
    }

    const blocked = await api.fetch(
      request('/v1/panel-auth/login', {
        method: 'POST',
        body: jsonBody({ username: 'admin', password: 'a-long-password' }),
      })
    )
    expect(blocked.status).toBe(429)
    expect(await blocked.json()).toMatchObject({ error: { code: 'rate_limited' } })
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('logs out and revokes the session', async () => {
    await auth.createOwner('admin', 'a-long-password')
    const api = createTestApi()
    const login = await auth.login('admin', 'a-long-password', 'test')

    const loggedOut = await api.fetch(
      request('/v1/panel-auth/login', {
        method: 'DELETE',
        headers: { [CLARA_PANEL_SESSION_HEADER]: login.token },
      })
    )
    expect(loggedOut.status).toBe(200)
    expect(claraPanelLogoutResultSchema.parse(await loggedOut.json())).toEqual({ ok: true })

    const status = await api.fetch(
      request('/v1/panel-auth/status', {
        headers: { [CLARA_PANEL_SESSION_HEADER]: login.token },
      })
    )
    expect(await status.json()).toMatchObject({ authenticated: false })

    const again = await api.fetch(
      request('/v1/panel-auth/login', {
        method: 'DELETE',
        headers: { [CLARA_PANEL_SESSION_HEADER]: login.token },
      })
    )
    expect(again.status).toBe(401)
    expect(await again.json()).toMatchObject({ error: { code: 'unauthorized' } })

    const missing = await api.fetch(request('/v1/panel-auth/login', { method: 'DELETE' }))
    expect(missing.status).toBe(401)
  })

  it('changes the password, preserves remember, and revokes other logins', async () => {
    await auth.createOwner('admin', 'a-long-password')
    const api = createTestApi()
    const remembered = await auth.login('admin', 'a-long-password', 'tab', true)
    const other = await auth.login('admin', 'a-long-password', 'other', false)

    const changed = await api.fetch(
      request('/v1/panel-auth/password', {
        method: 'POST',
        headers: { [CLARA_PANEL_SESSION_HEADER]: remembered.token },
        body: jsonBody({
          currentPassword: 'a-long-password',
          newPassword: 'another-long-password',
        }),
      })
    )
    expect(changed.status).toBe(200)
    const changedResult = claraPanelLoginResultSchema.parse(await changed.json())
    expect(changedResult).toMatchObject({ remember: true, maxAgeSeconds: 7_776_000 })
    expect(changedResult.token).not.toBe(remembered.token)

    for (const token of [remembered.token, other.token]) {
      const status = await api.fetch(
        request('/v1/panel-auth/status', {
          headers: { [CLARA_PANEL_SESSION_HEADER]: token },
        })
      )
      expect(await status.json()).toMatchObject({ authenticated: false })
    }
    const nextStatus = await api.fetch(
      request('/v1/panel-auth/status', {
        headers: { [CLARA_PANEL_SESSION_HEADER]: changedResult.token },
      })
    )
    expect(await nextStatus.json()).toMatchObject({ authenticated: true })

    const oldPassword = await api.fetch(
      request('/v1/panel-auth/login', {
        method: 'POST',
        body: jsonBody({ username: 'admin', password: 'a-long-password' }),
      })
    )
    expect(oldPassword.status).toBe(401)

    const newPassword = await api.fetch(
      request('/v1/panel-auth/login', {
        method: 'POST',
        body: jsonBody({ username: 'admin', password: 'another-long-password' }),
      })
    )
    expect(newPassword.status).toBe(200)

    const wrongCurrent = await api.fetch(
      request('/v1/panel-auth/password', {
        method: 'POST',
        headers: { [CLARA_PANEL_SESSION_HEADER]: changedResult.token },
        body: jsonBody({
          currentPassword: 'not-the-password',
          newPassword: 'yet-another-long-password',
        }),
      })
    )
    expect(wrongCurrent.status).toBe(401)
    expect(await wrongCurrent.json()).toMatchObject({ error: { code: 'invalid_credentials' } })

    const missingSession = await api.fetch(
      request('/v1/panel-auth/password', {
        method: 'POST',
        body: jsonBody({
          currentPassword: 'another-long-password',
          newPassword: 'yet-another-long-password',
        }),
      })
    )
    expect(missingSession.status).toBe(401)
    expect(await missingSession.json()).toMatchObject({ error: { code: 'unauthorized' } })
  })

  it('preserves validation error codes and body shapes', async () => {
    const api = createTestApi()

    const malformed = await api.fetch(
      request('/v1/panel-auth/setup', {
        method: 'POST',
        body: '{not-json',
      })
    )
    expect(malformed.status).toBe(400)
    expect(await malformed.json()).toMatchObject({ error: { code: 'invalid_json' } })

    const shortSetup = await api.fetch(
      request('/v1/panel-auth/setup', {
        method: 'POST',
        body: jsonBody({ username: 'admin', password: 'short' }),
      })
    )
    expect(shortSetup.status).toBe(400)
    expect(await shortSetup.json()).toMatchObject({ error: { code: 'invalid_password' } })

    const unknownField = await api.fetch(
      request('/v1/panel-auth/setup', {
        method: 'POST',
        body: jsonBody({ username: 'admin', password: 'a-long-password', extra: true }),
      })
    )
    expect(unknownField.status).toBe(400)
    expect(await unknownField.json()).toMatchObject({ error: { code: 'invalid_body' } })

    await auth.createOwner('admin', 'a-long-password')
    const badRemember = await api.fetch(
      request('/v1/panel-auth/login', {
        method: 'POST',
        body: jsonBody({ username: 'admin', password: 'a-long-password', remember: 'yes' }),
      })
    )
    expect(badRemember.status).toBe(400)
    expect(await badRemember.json()).toMatchObject({ error: { code: 'invalid_body' } })

    const wrongPassword = await api.fetch(
      request('/v1/panel-auth/login', {
        method: 'POST',
        body: jsonBody({ username: 'admin', password: 'not-the-password' }),
      })
    )
    expect(wrongPassword.status).toBe(401)
  })

  it('accepts the bundled E2EE agent marker', async () => {
    await auth.createOwner('admin', 'a-long-password')
    const api = createTestApi()

    const status = await api.fetch(
      request('/v1/panel-auth/status', { headers: { 'x-clara-agent': '1' } }, { auth: false })
    )
    expect(status.status).toBe(200)
    expect(await status.json()).toMatchObject({
      authenticated: false,
      setupRequired: false,
    })
  })
})
