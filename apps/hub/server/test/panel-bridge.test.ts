import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { livePanelRegistration, writePanelRegistration } from '@clara/runtime-state'
import { PANEL_API_VERSION, type PanelControls, type PanelSnapshot } from '@clara/shared-types'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies, PanelEndpoint } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { PanelControlService } from '../src/panel/controls.ts'
import { PanelAuth } from '../src/panel/auth.ts'
import { hashPassword } from '../src/panel/password.ts'
import type { PanelDataSource } from '../src/panel/runtime.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'
import { PanelUserStore } from '../src/store/panel-users.ts'
import { startPanelStack, type PanelStack } from './support/panel-stack.ts'

const tempDirs: string[] = []
const servers: PanelStack[] = []
const databases: ClaraDatabase[] = []

type PanelFixture = {
  server: PanelStack
  token: string
  endpoint: PanelEndpoint
  registrationFile: string
}

function deadPid(): number {
  for (let pid = 900_000; pid < 901_000; pid += 1) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return pid
    }
  }
  throw new Error('could not find a free pid')
}

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-panel-bridge-'))
  tempDirs.push(dir)
  return dir
}

function snapshot(): PanelSnapshot {
  return {
    apiVersion: PANEL_API_VERSION,
    generatedAt: new Date(0).toISOString(),
  } as PanelSnapshot
}

function source(): PanelDataSource {
  return {
    snapshot: async () => snapshot(),
    threads: async () => ({
      generatedAt: new Date(0).toISOString(),
      threads: [],
      harnesses: [],
      truncated: false,
    }),
  }
}

function controlsState(stopped: boolean): PanelControls {
  return {
    stopped,
    features: [],
    monitoring: { enabled: true },
    sync: { enabled: true, intervalMs: 30_000 },
    orchestration: {
      desired: false,
      effective: false,
      state: 'stopped',
      url: 'http://127.0.0.1:8789',
    },
  }
}

function fakeControls(): { controls: PanelControlService; stops: boolean[] } {
  const stops: boolean[] = []
  const controls = {
    setStopped: async (stopped: boolean) => {
      stops.push(stopped)
      return controlsState(stopped)
    },
  } as unknown as PanelControlService
  return { controls, stops }
}

async function startPanel(controls?: PanelControlService): Promise<PanelFixture> {
  const dir = tempDir()
  const db = openDatabase(join(dir, 'clara.db'))
  const users = new PanelUserStore(db)
  users.create('admin', await hashPassword('test-password'))
  const auth = new PanelAuth({ users, configDir: dir })
  const login = await auth.login('admin', 'test-password', 'test')
  const server = await startPanelStack({
    dir,
    backend: {
      source: source(),
      controls,
      auth,
    },
  })
  servers.push(server)
  databases.push(db)
  return {
    server,
    token: login.token,
    endpoint: { host: '127.0.0.1', port: server.port },
    registrationFile: join(dir, 'panel.json'),
  }
}

function createApi(panel?: () => PanelEndpoint | undefined) {
  const deps: ApiDependencies = {
    harness: {} as HarnessManager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 0,
    canAccess: () => true,
    sessionCount: () => 0,
    ...(panel ? { panel } : {}),
    log: () => undefined,
  }
  return createApiApp(deps, { token: 'secret' })
}

function tunnel(path: string, init: RequestInit = {}): Request {
  return new Request(`http://clara.local/v1/hub-panel${path}`, {
    ...init,
    headers: {
      'x-clara-agent': '1',
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    },
  })
}

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close()
  for (const db of databases.splice(0)) closeDatabase(db)
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('panel tunnel bridge', () => {
  it('returns a login token for a tunnel login and keeps cookie-only direct login', async () => {
    const panel = await startPanel()
    const api = createApi(() => panel.endpoint)

    const tunneled = await api.fetch(
      tunnel('/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-clara-panel': '1' },
        body: JSON.stringify({ username: 'admin', password: 'test-password', remember: true }),
      })
    )
    expect(tunneled.status).toBe(200)
    const body = (await tunneled.json()) as {
      user: { username: string }
      loginToken?: string
      remember?: boolean
    }
    expect(body.user.username).toBe('admin')
    expect(typeof body.loginToken).toBe('string')
    expect(body.remember).toBe(true)
    expect(tunneled.headers.get('set-cookie')).toBeNull()

    const direct = await fetch(`${panel.server.url}panel/api/v1/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-clara-panel': '1' },
      body: JSON.stringify({ username: 'admin', password: 'test-password' }),
    })
    expect(direct.status).toBe(200)
    expect(direct.headers.get('set-cookie')).toContain('clara_panel_login=')
    const directBody = (await direct.json()) as { loginToken?: string }
    expect(directBody.loginToken).toBeUndefined()
  })

  it('accepts a bearer login for status, password change, and logout', async () => {
    const panel = await startPanel()
    const api = createApi(() => panel.endpoint)

    const status = await api.fetch(
      tunnel('/status', { headers: { authorization: `Bearer ${panel.token}` } })
    )
    expect(status.status).toBe(200)
    expect(((await status.json()) as PanelSnapshot).apiVersion).toBe(PANEL_API_VERSION)

    const changed = await api.fetch(
      tunnel('/account/password', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${panel.token}`,
          'content-type': 'application/json',
          'x-clara-panel': '1',
        },
        body: JSON.stringify({
          currentPassword: 'test-password',
          newPassword: 'a-newer-password',
        }),
      })
    )
    expect(changed.status).toBe(200)
    const changedBody = (await changed.json()) as { loginToken?: string }
    expect(typeof changedBody.loginToken).toBe('string')
    const nextToken = changedBody.loginToken as string
    expect(changed.headers.get('set-cookie')).toBeNull()

    const oldToken = await api.fetch(
      tunnel('/status', { headers: { authorization: `Bearer ${panel.token}` } })
    )
    expect(oldToken.status).toBe(401)

    const loggedOut = await api.fetch(
      tunnel('/login', {
        method: 'DELETE',
        headers: { authorization: `Bearer ${nextToken}`, 'x-clara-panel': '1' },
      })
    )
    expect(loggedOut.status).toBe(200)
    expect(loggedOut.headers.get('set-cookie')).toBeNull()

    const afterLogout = await api.fetch(
      tunnel('/status', { headers: { authorization: `Bearer ${nextToken}` } })
    )
    expect(afterLogout.status).toBe(401)
  })

  it('still accepts the panel login cookie on the served panel', async () => {
    const panel = await startPanel()
    const response = await fetch(`${panel.server.url}panel/api/v1/status`, {
      headers: { cookie: `clara_panel_login=${panel.token}` },
    })
    expect(response.status).toBe(200)
  })

  it('preserves the query string', async () => {
    const panel = await startPanel()
    const api = createApi(() => panel.endpoint)

    const invalid = await api.fetch(
      tunnel('/threads?limit=abc', { headers: { authorization: `Bearer ${panel.token}` } })
    )
    expect(invalid.status).toBe(400)
    expect(((await invalid.json()) as { error: { code: string } }).error.code).toBe('invalid_query')

    const valid = await api.fetch(
      tunnel('/threads?limit=5', { headers: { authorization: `Bearer ${panel.token}` } })
    )
    expect(valid.status).toBe(200)
  })

  it('rejects paths that leave the panel API surface', async () => {
    const panel = await startPanel()
    const api = createApi(() => panel.endpoint)

    const traversal = await api.fetch(tunnel('/%2e%2e%2f%2e%2e%2fhealth'))
    expect(traversal.status).toBe(400)
    expect(((await traversal.json()) as { error: { code: string } }).error.code).toBe(
      'invalid_path'
    )

    const sibling = await api.fetch(
      new Request('http://clara.local/v1/hub-panels/status', {
        headers: { 'x-clara-agent': '1' },
      })
    )
    expect(sibling.status).toBe(404)
  })

  it('returns panel_unavailable when the panel is not running', async () => {
    const api = createApi(() => undefined)
    const response = await api.fetch(tunnel('/status'))
    expect(response.status).toBe(503)
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'panel_unavailable'
    )

    const disabled = createApi()
    expect((await disabled.fetch(tunnel('/status'))).status).toBe(503)
  })

  it('resolves a live panel registration and rejects a stale one with 503', async () => {
    const panel = await startPanel()
    const live = createApi(() => {
      const registration = livePanelRegistration(panel.registrationFile)
      return registration ? { host: registration.host, port: registration.port } : undefined
    })
    const status = await live.fetch(
      tunnel('/status', { headers: { authorization: `Bearer ${panel.token}` } })
    )
    expect(status.status).toBe(200)

    await panel.server.close()
    const stale = createApi(() => {
      const registration = livePanelRegistration(panel.registrationFile)
      return registration ? { host: registration.host, port: registration.port } : undefined
    })
    expect((await stale.fetch(tunnel('/status'))).status).toBe(503)

    const dir = tempDir()
    const file = join(dir, 'panel.json')
    writePanelRegistration(
      {
        schema: 1,
        pid: deadPid(),
        host: '127.0.0.1',
        port: 8790,
        url: 'http://127.0.0.1:8790/',
        startedAt: new Date().toISOString(),
        version: '1.0.0',
      },
      file
    )
    const dead = createApi(() => {
      const registration = livePanelRegistration(file)
      return registration ? { host: registration.host, port: registration.port } : undefined
    })
    const response = await dead.fetch(tunnel('/status'))
    expect(response.status).toBe(503)
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'panel_unavailable'
    )
  })

  it('rejects Go offline through the tunnel and forwards Go online', async () => {
    const { controls, stops } = fakeControls()
    const panel = await startPanel(controls)
    const api = createApi(() => panel.endpoint)
    const agent = (stopped: boolean) =>
      api.fetch(
        tunnel('/agent', {
          method: 'POST',
          headers: {
            authorization: `Bearer ${panel.token}`,
            'content-type': 'application/json',
            'x-clara-panel': '1',
          },
          body: JSON.stringify({ stopped }),
        })
      )

    const offline = await agent(true)
    expect(offline.status).toBe(403)
    expect(((await offline.json()) as { error: { code: string } }).error.code).toBe('control_path')
    expect(stops).toEqual([])

    const online = await agent(false)
    expect(online.status).toBe(200)
    expect(stops).toEqual([false])
  })

  it('caps the forwarded body at the panel limit', async () => {
    const panel = await startPanel()
    const api = createApi(() => panel.endpoint)

    const response = await api.fetch(
      tunnel('/features', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${panel.token}`,
          'content-type': 'application/json',
          'x-clara-panel': '1',
        },
        body: JSON.stringify({
          feature: 'relay',
          enabled: false,
          padding: 'x'.repeat(9_000),
        }),
      })
    )
    expect(response.status).toBe(413)
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'body_too_large'
    )
  })
})
