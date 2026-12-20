import { describe, expect, it } from 'vitest'
import { claraSshLinkLogsResponseSchema, claraSshLinkResponseSchema } from '@clara/api-contract'
import type { PanelSshLink, PanelSshLinkInput } from '@clara/shared-types'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { PanelControlError, type PanelSshLinkControl } from '../src/panel/controls.ts'
import type { SshLinkService } from '../src/ssh/service.ts'

const AUTH = { authorization: 'Bearer secret' }

function createTestApi(sshLinks?: PanelSshLinkControl) {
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
    ...(sshLinks ? { sshLinks: () => sshLinks as unknown as SshLinkService } : {}),
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}, authorized = true): Request {
  const headers = new Headers(init.headers)
  if (authorized && !headers.has('authorization')) {
    headers.set('authorization', AUTH.authorization)
  }
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

function jsonRequest(path: string, method: string, value?: unknown): Request {
  return request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  })
}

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

describe('SSH host link hub API routes', () => {
  it('requires API auth and serves the list and one link', async () => {
    const sshLinks = fakeSshLinks()
    const app = createTestApi(sshLinks)

    const anonymous = await app.fetch(request('/v1/ssh-links', {}, false))
    expect(anonymous.status).toBe(401)

    const list = await app.fetch(request('/v1/ssh-links'))
    expect(list.status).toBe(200)
    expect(await list.json()).toEqual({ links: [sampleLink()] })

    const item = await app.fetch(request('/v1/ssh-links/link-1'))
    expect(item.status).toBe(200)
    expect(claraSshLinkResponseSchema.parse(await item.json())).toEqual({ link: sampleLink() })

    const missing = await app.fetch(request('/v1/ssh-links/unknown'))
    expect(missing.status).toBe(404)
  })

  it('validates create and update bodies and routes through the service', async () => {
    const sshLinks = fakeSshLinks()
    const app = createTestApi(sshLinks)

    const unknown = await app.fetch(
      jsonRequest('/v1/ssh-links', 'POST', {
        alias: 'build-box',
        remotePort: 8788,
        command: 'rm -rf /',
      })
    )
    expect(unknown.status).toBe(400)
    expect(await unknown.json()).toMatchObject({ error: { code: 'invalid_body' } })
    expect(sshLinks.calls).toHaveLength(0)

    const missingHost = await app.fetch(jsonRequest('/v1/ssh-links', 'POST', { remotePort: 8788 }))
    expect(missingHost.status).toBe(400)
    expect(await missingHost.json()).toMatchObject({ error: { code: 'invalid_ssh_target' } })

    const created = await app.fetch(
      jsonRequest('/v1/ssh-links', 'POST', { alias: 'build-box', remotePort: 8788 })
    )
    expect(created.status).toBe(200)
    expect(await created.json()).toMatchObject({
      link: { id: 'created-link', alias: 'build-box', remotePort: 8788 },
    })
    expect(sshLinks.calls).toEqual([
      { method: 'create', args: [{ alias: 'build-box', remotePort: 8788 }] },
    ])

    const patched = await app.fetch(
      jsonRequest('/v1/ssh-links/link-1', 'PATCH', { name: 'Renamed' })
    )
    expect(patched.status).toBe(200)
    expect(await patched.json()).toMatchObject({ link: { name: 'Renamed' } })

    const badPatch = await app.fetch(
      jsonRequest('/v1/ssh-links/link-1', 'PATCH', { remotePort: 0 })
    )
    expect(badPatch.status).toBe(400)

    const emptyPatch = await app.fetch(jsonRequest('/v1/ssh-links/link-1', 'PATCH', {}))
    expect(emptyPatch.status).toBe(400)
  })

  it('routes open, close, refresh, adapter control, and delete', async () => {
    const sshLinks = fakeSshLinks()
    const app = createTestApi(sshLinks)

    const opened = await app.fetch(jsonRequest('/v1/ssh-links/link-1/open', 'POST'))
    expect(opened.status).toBe(200)
    expect(await opened.json()).toMatchObject({ link: { state: 'open' } })
    const closed = await app.fetch(jsonRequest('/v1/ssh-links/link-1/close', 'POST'))
    expect(closed.status).toBe(200)
    const refreshed = await app.fetch(jsonRequest('/v1/ssh-links/link-1/refresh', 'POST'))
    expect(refreshed.status).toBe(200)

    const wrongMethod = await app.fetch(request('/v1/ssh-links/link-1/open'))
    expect(wrongMethod.status).toBe(404)

    const started = await app.fetch(jsonRequest('/v1/ssh-links/link-1/adapters/h1/start', 'POST'))
    expect(started.status).toBe(200)
    const stopped = await app.fetch(jsonRequest('/v1/ssh-links/link-1/adapters/h1/stop', 'POST'))
    expect(stopped.status).toBe(200)
    const badAction = await app.fetch(
      jsonRequest('/v1/ssh-links/link-1/adapters/h1/restart', 'POST')
    )
    expect(badAction.status).toBe(404)

    const removed = await app.fetch(request('/v1/ssh-links/link-1', { method: 'DELETE' }))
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

    const missing = await app.fetch(jsonRequest('/v1/ssh-links/missing/open', 'POST'))
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({ error: { code: 'ssh_link_not_found' } })
  })

  it('parses and validates log queries', async () => {
    const sshLinks = fakeSshLinks()
    const app = createTestApi(sshLinks)

    const linkLogs = await app.fetch(request('/v1/ssh-links/link-1/logs?source=link&limit=5'))
    expect(linkLogs.status).toBe(200)
    expect(claraSshLinkLogsResponseSchema.parse(await linkLogs.json())).toMatchObject({
      linkId: 'link-1',
      entries: [{ source: 'link', line: 'hello' }],
      truncated: false,
    })
    const adapterLogs = await app.fetch(
      request('/v1/ssh-links/link-1/logs?source=adapter&harnessId=h1&limit=20')
    )
    expect(adapterLogs.status).toBe(200)

    for (const path of [
      '/v1/ssh-links/link-1/logs?source=system',
      '/v1/ssh-links/link-1/logs?limit=0',
      '/v1/ssh-links/link-1/logs?limit=501',
      `/v1/ssh-links/link-1/logs?source=adapter&harnessId=${'x'.repeat(129)}`,
    ]) {
      const response = await app.fetch(request(path))
      expect(response.status, path).toBe(400)
      expect(await response.json()).toMatchObject({ error: { code: 'invalid_query' } })
    }

    const wrongMethod = await app.fetch(jsonRequest('/v1/ssh-links/link-1/logs', 'POST', {}))
    expect(wrongMethod.status).toBe(404)

    expect(sshLinks.calls).toEqual([
      { method: 'logs', args: ['link-1', { source: 'link', limit: 5 }] },
      { method: 'logs', args: ['link-1', { source: 'adapter', harnessId: 'h1', limit: 20 }] },
    ])
  })

  it('returns 503 when the hub has no SSH link service', async () => {
    const app = createTestApi()
    const response = await app.fetch(request('/v1/ssh-links'))
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ error: { code: 'ssh_links_unavailable' } })
  })
})
