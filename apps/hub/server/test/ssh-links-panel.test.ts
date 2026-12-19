import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PANEL_API_VERSION, type PanelSshLink, type PanelSshLinkInput } from '@clara/shared-types'
import {
  PanelControlError,
  type PanelControlService,
  type PanelSshLinkControl,
} from '../src/panel/controls.ts'
import { PanelAuth } from '../src/panel/auth.ts'
import { hashPassword } from '../src/panel/password.ts'
import type { PanelDataSource } from '../src/panel/runtime.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'
import { PanelUserStore } from '../src/store/panel-users.ts'
import { startPanelStack, type PanelStack } from './support/panel-stack.ts'

const tempDirs: string[] = []
const servers: PanelStack[] = []
const databases: ClaraDatabase[] = []
const cookies = new WeakMap<PanelStack, string>()

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-ssh-panel-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close()
  for (const db of databases.splice(0)) closeDatabase(db)
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function sampleLink(overrides: Partial<PanelSshLink> = {}): PanelSshLink {
  return {
    id: 'link-1',
    name: 'Build host',
    alias: 'build-box',
    remotePort: 8788,
    desired: 'down',
    state: 'stopped',
    reachable: false,
    since: new Date(0).toISOString(),
    adapters: [],
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...overrides,
  }
}

function source(): PanelDataSource {
  return {
    snapshot: async () => ({ apiVersion: PANEL_API_VERSION }) as never,
  }
}

type FakeSshLinks = PanelSshLinkControl & {
  calls: Array<{ method: string; args: unknown[] }>
}

function fakeSshLinks(link = sampleLink()): FakeSshLinks {
  const calls: Array<{ method: string; args: unknown[] }> = []
  return {
    calls,
    list: () => {
      calls.push({ method: 'list', args: [] })
      return { links: [link] }
    },
    create: async (input: PanelSshLinkInput) => {
      calls.push({ method: 'create', args: [input] })
      if (!input.alias && !input.hostname) {
        throw new PanelControlError(400, 'invalid_ssh_target', 'Enter a valid SSH hostname or IP')
      }
      return { link: { ...link, ...input, id: 'created-link' } }
    },
    update: async (id, update) => {
      calls.push({ method: 'update', args: [id, update] })
      return { link: { ...link, ...update } }
    },
    remove: async (id) => {
      calls.push({ method: 'remove', args: [id] })
      return { ok: true }
    },
    open: async (id) => {
      calls.push({ method: 'open', args: [id] })
      if (id === 'missing') {
        throw new PanelControlError(
          404,
          'ssh_link_not_found',
          'That SSH host link no longer exists'
        )
      }
      return { link: { ...link, desired: 'up', state: 'open' } }
    },
    close: async (id) => {
      calls.push({ method: 'close', args: [id] })
      return { link }
    },
    refresh: async (id) => {
      calls.push({ method: 'refresh', args: [id] })
      return { link }
    },
    startAdapter: async (id, harnessId) => {
      calls.push({ method: 'startAdapter', args: [id, harnessId] })
      return { link }
    },
    stopAdapter: async (id, harnessId) => {
      calls.push({ method: 'stopAdapter', args: [id, harnessId] })
      return { link }
    },
    logs: async (id, query) => {
      calls.push({ method: 'logs', args: [id, query] })
      return {
        linkId: id,
        entries: [{ at: new Date(0).toISOString(), source: 'link', line: 'hello' }],
        truncated: false,
      }
    },
  }
}

async function start(sshLinks?: PanelSshLinkControl): Promise<PanelStack> {
  const dir = tempDir()
  const db = openDatabase(join(dir, 'clara.db'))
  const users = new PanelUserStore(db)
  users.create('admin', await hashPassword('test-password'))
  const auth = new PanelAuth({ users, configDir: dir })
  const login = await auth.login('admin', 'test-password', 'test')
  const controls = {
    ...(sshLinks ? { sshLinks } : {}),
  } as unknown as PanelControlService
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
  cookies.set(server, `clara_panel_login=${login.token}`)
  return server
}

function request(
  server: PanelStack,
  method: string,
  path: string,
  body?: unknown,
  options: { mutation?: boolean; contentType?: string | null; cookie?: boolean } = {}
): Promise<Response> {
  const headers: Record<string, string> = {}
  if (options.cookie !== false) headers.cookie = cookies.get(server) ?? ''
  if (options.mutation !== false && method !== 'GET' && method !== 'HEAD') {
    headers['x-clara-panel'] = '1'
  }
  if (body !== undefined) {
    const type = options.contentType === undefined ? 'application/json' : options.contentType
    if (type) headers['content-type'] = type
  }
  return fetch(`${server.url}panel/api/v1/${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
}

describe('SSH host link panel routes', () => {
  it('requires authentication and serves the link list', async () => {
    const sshLinks = fakeSshLinks()
    const server = await start(sshLinks)

    const anonymous = await request(server, 'GET', 'ssh-links', undefined, { cookie: false })
    expect(anonymous.status).toBe(401)

    const list = await request(server, 'GET', 'ssh-links')
    expect(list.status).toBe(200)
    expect(await list.json()).toEqual({ links: [sampleLink()] })

    const item = await request(server, 'GET', 'ssh-links/link-1')
    expect(item.status).toBe(200)
    expect(await item.json()).toEqual({ link: sampleLink() })

    const missing = await request(server, 'GET', 'ssh-links/unknown')
    expect(missing.status).toBe(404)
  })

  it('validates create/update bodies, guards, and body limits', async () => {
    const sshLinks = fakeSshLinks()
    const server = await start(sshLinks)

    const noHeader = await request(
      server,
      'POST',
      'ssh-links',
      { alias: 'build-box', remotePort: 8788 },
      { mutation: false }
    )
    expect(noHeader.status).toBe(403)

    const wrongType = await request(
      server,
      'POST',
      'ssh-links',
      { alias: 'build-box', remotePort: 8788 },
      { contentType: 'text/plain' }
    )
    expect(wrongType.status).toBe(415)

    const unknown = await request(server, 'POST', 'ssh-links', {
      alias: 'build-box',
      remotePort: 8788,
      command: 'rm -rf /',
    })
    expect(unknown.status).toBe(400)
    expect(sshLinks.calls).toHaveLength(0)

    const invalid = await request(server, 'POST', 'ssh-links', {
      alias: 'build-box',
      remotePort: 8788,
      extra: true,
    })
    expect(invalid.status).toBe(400)

    const missingHost = await request(server, 'POST', 'ssh-links', { remotePort: 8788 })
    expect(missingHost.status).toBe(400)
    expect(await missingHost.json()).toMatchObject({
      error: { code: 'invalid_ssh_target' },
    })

    const created = await request(server, 'POST', 'ssh-links', {
      alias: 'build-box',
      remotePort: 8788,
    })
    expect(created.status).toBe(200)
    expect(await created.json()).toMatchObject({
      link: { id: 'created-link', alias: 'build-box', remotePort: 8788 },
    })
    expect(sshLinks.calls).toEqual([
      { method: 'create', args: [{ alias: 'build-box', remotePort: 8788 }] },
    ])

    const tooLarge = await request(server, 'POST', 'ssh-links', {
      alias: 'build-box',
      remotePort: 8788,
      name: 'x'.repeat(9 * 1024),
    })
    expect(tooLarge.status).toBe(413)

    const patched = await request(server, 'PATCH', 'ssh-links/link-1', { name: 'Renamed' })
    expect(patched.status).toBe(200)
    expect(await patched.json()).toMatchObject({ link: { name: 'Renamed' } })

    const badPatch = await request(server, 'PATCH', 'ssh-links/link-1', { remotePort: 0 })
    expect(badPatch.status).toBe(400)

    const emptyPatch = await request(server, 'PATCH', 'ssh-links/link-1', {})
    expect(emptyPatch.status).toBe(400)
  })

  it('routes open, close, refresh, adapter control, and delete', async () => {
    const sshLinks = fakeSshLinks()
    const server = await start(sshLinks)

    const opened = await request(server, 'POST', 'ssh-links/link-1/open', {})
    expect(opened.status).toBe(200)
    expect(await opened.json()).toMatchObject({ link: { state: 'open' } })
    const closed = await request(server, 'POST', 'ssh-links/link-1/close', {})
    expect(closed.status).toBe(200)
    const refreshed = await request(server, 'POST', 'ssh-links/link-1/refresh', {})
    expect(refreshed.status).toBe(200)

    const wrongMethod = await request(server, 'GET', 'ssh-links/link-1/open')
    expect(wrongMethod.status).toBe(405)

    const started = await request(server, 'POST', 'ssh-links/link-1/adapters/h1/start', {})
    expect(started.status).toBe(200)
    const stopped = await request(server, 'POST', 'ssh-links/link-1/adapters/h1/stop', {})
    expect(stopped.status).toBe(200)
    const badAction = await request(server, 'POST', 'ssh-links/link-1/adapters/h1/restart', {})
    expect(badAction.status).toBe(404)

    const removed = await request(server, 'DELETE', 'ssh-links/link-1')
    expect(removed.status).toBe(200)
    expect(await removed.json()).toEqual({ ok: true })

    expect(sshLinks.calls).toEqual([
      { method: 'open', args: ['link-1'] },
      { method: 'close', args: ['link-1'] },
      { method: 'refresh', args: ['link-1'] },
      { method: 'startAdapter', args: ['link-1', 'h1'] },
      { method: 'stopAdapter', args: ['link-1', 'h1'] },
      { method: 'remove', args: ['link-1'] },
    ])

    const missing = await request(server, 'POST', 'ssh-links/missing/open', {})
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({
      error: { code: 'ssh_link_not_found' },
    })
  })

  it('parses and validates log queries', async () => {
    const sshLinks = fakeSshLinks()
    const server = await start(sshLinks)

    const linkLogs = await request(server, 'GET', 'ssh-links/link-1/logs?source=link&limit=5')
    expect(linkLogs.status).toBe(200)
    expect(await linkLogs.json()).toMatchObject({
      linkId: 'link-1',
      entries: [{ source: 'link', line: 'hello' }],
      truncated: false,
    })
    const adapterLogs = await request(
      server,
      'GET',
      'ssh-links/link-1/logs?source=adapter&harnessId=h1&limit=20'
    )
    expect(adapterLogs.status).toBe(200)

    const badSource = await request(server, 'GET', 'ssh-links/link-1/logs?source=system')
    expect(badSource.status).toBe(400)
    const badLimit = await request(server, 'GET', 'ssh-links/link-1/logs?limit=0')
    expect(badLimit.status).toBe(400)
    const hugeLimit = await request(server, 'GET', 'ssh-links/link-1/logs?limit=501')
    expect(hugeLimit.status).toBe(400)
    const longHarness = await request(
      server,
      'GET',
      `ssh-links/link-1/logs?source=adapter&harnessId=${'x'.repeat(129)}`
    )
    expect(longHarness.status).toBe(400)

    const wrongMethod = await request(server, 'POST', 'ssh-links/link-1/logs', {})
    expect(wrongMethod.status).toBe(405)

    expect(sshLinks.calls).toEqual([
      { method: 'logs', args: ['link-1', { source: 'link', limit: 5 }] },
      { method: 'logs', args: ['link-1', { source: 'adapter', harnessId: 'h1', limit: 20 }] },
    ])
  })

  it('returns 503 when the hub has no SSH link control', async () => {
    const server = await start()
    const response = await request(server, 'GET', 'ssh-links')
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      error: { code: 'ssh_links_unavailable' },
    })
  })
})
