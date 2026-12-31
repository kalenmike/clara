import { describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gitLocalBaseCommand } from '../src/git.ts'
import { createAdapterApp } from '../src/handler.ts'
import {
  OpenCodeGateway,
  type OpenCodeAccess,
  type OpenCodeBackend,
  type OpenCodeBackendChange,
  type OpenCodeBackendChangeListener,
} from '../src/opencode.ts'
import {
  createFakeFetch,
  emptyResponse,
  jsonResponse,
  type CapturedRequest,
} from './fake-opencode.ts'

const INFO = {
  protocol: 3,
  adapter: { name: 'opencode', version: '0.1.0' },
  harness: { kind: 'opencode', version: '2.5.1' },
  capabilities: { threads: true },
}

const SESSION = {
  id: 's1',
  projectID: 'p1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
  location: { directory: '/repo' },
}

const HARNESS_SESSION = {
  id: 's1',
  harnessProjectID: 'p1',
  mode: { kind: 'act', label: 'Act', optionID: 'build', planAvailable: false },
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
  location: { directory: '/repo' },
}

describe('adapter handler', () => {
  it('passes an always reply through to OpenCode', async () => {
    const { fetch, requests } = createFakeFetch(() => emptyResponse(204))
    const response = await createApp(fetch).request(
      '/harness/v1/threads/s1/permissions/per_1/reply',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision: 'always' }),
      }
    )

    expect(response.status).toBe(204)
    expect(requests[0]?.url.pathname).toBe('/api/session/s1/permission/per_1/reply')
    expect(JSON.parse(requests[0]?.body ?? '')).toEqual({ decision: 'always' })
  })

  it('archives every thread in a project record', async () => {
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.method === 'GET') return jsonResponse({ data: [SESSION], cursor: {} })
      return emptyResponse(204)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/projects/p1/archive', { method: 'POST' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ affected: 1 })
    expect(requests[0]?.method).toBe('GET')
    expect(requests[0]?.url.pathname).toBe('/api/session')
    expect(requests[0]?.url.searchParams.get('project')).toBe('p1')
    expect(requests[0]?.url.searchParams.get('archived')).toBe('false')
    expect(requests[1]?.method).toBe('PATCH')
    expect(requests[1]?.url.pathname).toBe('/api/session/s1')
  })

  it('deletes every thread in a project record', async () => {
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.method === 'GET') return jsonResponse({ data: [SESSION], cursor: {} })
      return emptyResponse(204)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/projects/p1', { method: 'DELETE' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ affected: 1 })
    expect(requests[0]?.url.searchParams.get('archived')).toBeNull()
    expect(requests[1]?.method).toBe('DELETE')
    expect(requests[1]?.url.pathname).toBe('/api/session/s1')
  })

  it('returns adapter info without touching OpenCode', async () => {
    const { fetch, requests } = createFakeFetch(() => jsonResponse({}))
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/info')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(INFO)
    expect(requests).toHaveLength(0)
  })

  it('passes running child sessions through with their parent', async () => {
    // OpenCode's active map lists every running session in its server process,
    // including delegated child/subagent sessions.
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/session/active') {
        return jsonResponse({
          data: {
            parent: { type: 'running' },
            child: { type: 'running' },
          },
        })
      }
      return emptyResponse(204)
    })

    const response = await createApp(fetch).request('/harness/v1/threads/active')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      parent: { type: 'running' },
      child: { type: 'running' },
    })
    expect(requests.map((request) => request.url.pathname)).toEqual(['/api/session/active'])
  })

  it('cancels a queued prompt without stopping the active run', async () => {
    const inbox = {
      id: 'm1',
      sessionID: 's1',
      time: { created: 1 },
      type: 'user',
      delivery: 'steer',
      payload: { text: 'oops' },
    }
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/session/s1/inbox') return jsonResponse({ data: [inbox] })
      if (request.url.pathname === '/api/session/s1/message/m1') {
        return jsonResponse({ _tag: 'MessageNotFoundError', message: 'Message not found' }, 404)
      }
      return emptyResponse(204)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/threads/s1/retract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messageID: 'm1' }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ kind: 'cancelled' })
    expect(requests.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'GET /api/session/s1/inbox',
      'DELETE /api/session/s1/inbox/m1',
      'GET /api/session/s1/message/m1',
    ])
  })

  it('interrupts and stages a rollback for a delivered prompt', async () => {
    const message = { id: 'm1', time: { created: 1 }, type: 'user', text: 'oops' }
    const revert = { messageID: 'm1', files: [] }
    const { fetch, requests } = createFakeFetch((request) => {
      switch (request.url.pathname) {
        case '/api/session/s1/inbox':
          return jsonResponse({ data: [] })
        case '/api/session/s1/message/m1':
          return jsonResponse({ data: message })
        case '/api/session/active':
          return jsonResponse({ data: { s1: { type: 'running' } } })
        case '/api/session/s1/interrupt':
          return jsonResponse({ interrupted: true })
        case '/api/session/s1/revert/stage':
          return jsonResponse({ data: revert })
        default:
          return emptyResponse(204)
      }
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/threads/s1/retract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messageID: 'm1' }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ kind: 'reverted', revert })
    expect(requests.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'GET /api/session/s1/inbox',
      'GET /api/session/s1/message/m1',
      'GET /api/session/active',
      'POST /api/session/s1/interrupt',
      'POST /api/experimental/session/s1/wait',
      'POST /api/session/s1/revert/stage',
    ])
    const staging = requests.find((request) => request.url.pathname.endsWith('/revert/stage'))
    expect(JSON.parse(staging?.body ?? '{}')).toEqual({ messageID: 'm1', files: false })
  })

  it('stages a rollback for an idle thread without interrupting', async () => {
    const message = { id: 'm1', time: { created: 1 }, type: 'user', text: 'oops' }
    const revert = { messageID: 'm1' }
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/session/s1/inbox') return jsonResponse({ data: [] })
      if (request.url.pathname === '/api/session/s1/message/m1')
        return jsonResponse({ data: message })
      if (request.url.pathname === '/api/session/active') return jsonResponse({ data: {} })
      return jsonResponse({ data: revert })
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/threads/s1/retract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messageID: 'm1', files: true }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ kind: 'reverted', revert })
    expect(requests.some((request) => request.url.pathname.endsWith('/interrupt'))).toBe(false)
    const staging = requests.find((request) => request.url.pathname.endsWith('/revert/stage'))
    expect(JSON.parse(staging?.body ?? '{}')).toEqual({ messageID: 'm1', files: true })
  })

  it('clears and commits a staged rollback', async () => {
    const { fetch, requests } = createFakeFetch(() => emptyResponse(204))
    const app = createApp(fetch)

    const cleared = await app.request('/harness/v1/threads/s1/retract', { method: 'DELETE' })
    const committed = await app.request('/harness/v1/threads/s1/retract/commit', {
      method: 'POST',
    })

    expect(cleared.status).toBe(204)
    expect(committed.status).toBe(204)
    expect(requests.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'DELETE /api/session/s1/revert',
      'POST /api/session/s1/revert/commit',
    ])
  })

  it('returns the live health probe', async () => {
    const { fetch } = createFakeFetch(() =>
      jsonResponse({ version: '2.5.1', pid: 1, urls: [], paths: { tmp: '/tmp' } })
    )
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/health')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ ok: true, code: 'ok', version: '2.5.1' })
  })

  it('maps thread query parameters into the typed SDK call', async () => {
    const { fetch, requests } = createFakeFetch(() => jsonResponse({ data: [SESSION], cursor: {} }))
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/threads?project=p1&limit=5&archived=true')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: [HARNESS_SESSION], cursor: {} })
    expect(requests[0]?.url.pathname).toBe('/api/session')
    expect(requests[0]?.url.searchParams.get('project')).toBe('p1')
    expect(requests[0]?.url.searchParams.get('limit')).toBe('5')
    expect(requests[0]?.url.searchParams.get('archived')).toBe('true')
  })

  it('maps a fork session id to a Clara thread id', async () => {
    const forked = {
      ...SESSION,
      id: 's2',
      parentID: 's1',
      fork: {
        sessionID: 's1',
        boundary: { type: 'before' as const, messageID: 'm1' },
      },
    }
    const { fetch } = createFakeFetch(() => jsonResponse({ data: [forked], cursor: {} }))
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/threads')

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: Array<{ fork?: Record<string, unknown> }>
    }
    expect(body.data[0]?.fork).toEqual({
      threadID: 's1',
      boundary: { type: 'before', messageID: 'm1' },
    })
  })

  it('uses the harness default model when a new thread has none', async () => {
    const defaultModel = {
      id: 'opencode/gpt-5',
      modelID: 'gpt-5',
      providerID: 'opencode',
      name: 'GPT-5',
      capabilities: { tools: true, input: ['text'], output: ['text'] },
      variants: [],
      time: { released: 1 },
      cost: [],
      status: 'active',
      enabled: true,
      limit: { context: 1, output: 1 },
    }
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/model/default') {
        return jsonResponse({ location: { directory: '/repo' }, data: defaultModel })
      }
      if (request.method === 'POST' && request.url.pathname === '/api/session') {
        return jsonResponse({ data: SESSION })
      }
      return jsonResponse(SESSION)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/threads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'New', location: { directory: '/repo' } }),
    })

    expect(response.status).toBe(200)
    const lookup = requests.find((request) => request.url.pathname === '/api/model/default')
    expect(lookup?.url.searchParams.get('location[directory]')).toBe('/repo')
    const created = requests.find(
      (request) => request.method === 'POST' && request.url.pathname === '/api/session'
    )
    expect(JSON.parse(created?.body ?? '{}')).toMatchObject({
      title: 'New',
      location: { directory: '/repo' },
      model: { id: 'gpt-5', providerID: 'opencode' },
    })
  })

  it('keeps a requested model instead of asking for the default', async () => {
    const { fetch, requests } = createFakeFetch((request) =>
      request.method === 'POST' && request.url.pathname === '/api/session'
        ? jsonResponse({ data: SESSION })
        : jsonResponse(SESSION)
    )
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/threads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'New',
        location: { directory: '/repo' },
        model: { id: 'chosen', providerID: 'p1' },
      }),
    })

    expect(response.status).toBe(200)
    expect(requests.some((request) => request.url.pathname === '/api/model/default')).toBe(false)
    const created = requests.find(
      (request) => request.method === 'POST' && request.url.pathname === '/api/session'
    )
    expect(JSON.parse(created?.body ?? '{}')).toMatchObject({
      model: { id: 'chosen', providerID: 'p1' },
    })
  })

  it('maps a flat location query into the SDK location parameter', async () => {
    const location = {
      directory: '/repo',
      project: { id: 'p1', directory: '/repo', canonical: '/repo' },
    }
    const expected = {
      directory: '/repo',
      harnessProject: { id: 'p1', directory: '/repo', canonical: '/repo' },
    }
    const { fetch, requests } = createFakeFetch(() => jsonResponse(location))
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/locations?directory=%2Frepo')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(expected)
    expect(requests[0]?.url.pathname).toBe('/api/location')
    expect(requests[0]?.url.searchParams.get('location[directory]')).toBe('/repo')
  })

  it('accepts the legacy nested location query from older hubs', async () => {
    const location = {
      directory: '/workspace/clara',
      project: { id: 'p1', directory: '/workspace/clara', canonical: '/workspace/clara' },
    }
    const expected = {
      directory: '/workspace/clara',
      harnessProject: {
        id: 'p1',
        directory: '/workspace/clara',
        canonical: '/workspace/clara',
      },
    }
    const { fetch, requests } = createFakeFetch(() => jsonResponse(location))
    const app = createApp(fetch)

    const response = await app.request(
      '/harness/v1/locations?location%5Bdirectory%5D=%2Fworkspace%2Fclara'
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(expected)
    expect(requests[0]?.url.pathname).toBe('/api/location')
    expect(requests[0]?.url.searchParams.get('location[directory]')).toBe('/workspace/clara')
  })

  it('maps a location-scoped file find request', async () => {
    const files = {
      location: { directory: '/repo' },
      data: [{ path: 'src/index.ts', type: 'file' }],
    }
    const { fetch, requests } = createFakeFetch(() => jsonResponse(files))
    const app = createApp(fetch)

    const response = await app.request(
      '/harness/v1/files/find?directory=%2Frepo&query=index&type=file&limit=5'
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(files)
    expect(requests[0]?.url.pathname).toBe('/api/fs/find')
    expect(requests[0]?.url.searchParams.get('location[directory]')).toBe('/repo')
    expect(requests[0]?.url.searchParams.get('query')).toBe('index')
    expect(requests[0]?.url.searchParams.get('type')).toBe('file')
    expect(requests[0]?.url.searchParams.get('limit')).toBe('5')
  })

  it('lists and reads files through the shared runtime', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'clara-opencode-files-'))
    writeFileSync(join(directory, 'index.ts'), 'export const index = 1\n')
    const { fetch } = createFakeFetch(() => jsonResponse({}))
    const app = createApp(fetch)

    const listResponse = await app.request(
      `/harness/v1/files/list?directory=${encodeURIComponent(directory)}`
    )
    expect(listResponse.status).toBe(200)
    expect(await listResponse.json()).toMatchObject({
      location: { directory },
      data: [{ name: 'index.ts', path: 'index.ts', type: 'file' }],
    })

    const readResponse = await app.request(
      `/harness/v1/files/read?directory=${encodeURIComponent(directory)}&path=index.ts`
    )
    expect(readResponse.status).toBe(200)
    expect(await readResponse.json()).toMatchObject({
      data: { path: 'index.ts', content: 'export const index = 1\n', binary: false },
    })
  })

  it('finds artifacts across every message page', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'clara-opencode-artifacts-'))
    const shot = join(directory, 'shot.png')
    writeFileSync(shot, 'png')
    const reply = (id: string, text: string) => ({
      id,
      type: 'assistant',
      time: { created: Date.now() },
      agent: 'build',
      model: { id: 'm', providerID: 'p' },
      content: [{ type: 'text', text }],
    })
    const { fetch } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/session/s1') return jsonResponse({ data: SESSION })
      const cursor = request.url.searchParams.get('cursor')
      if (cursor === 'end') return jsonResponse({ data: [], cursor: { next: 'end-again' } })
      return cursor === 'older'
        ? jsonResponse({ data: [reply('m1', `Saved ${shot}`)], cursor: { next: 'end' } })
        : jsonResponse({ data: [reply('m2', 'Done')], cursor: { next: 'older' } })
    })

    const response = await createApp(fetch).request('/harness/v1/threads/s1/artifacts')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: [{ path: shot, mime: 'image/png' }] })
  })

  it('lists and creates host directories for the folder picker', async () => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'clara-opencode-dirs-')))
    mkdirSync(join(directory, 'beta'))
    mkdirSync(join(directory, 'Alpha'))
    writeFileSync(join(directory, 'file.txt'), 'not a directory')
    const { fetch } = createFakeFetch(() => jsonResponse({}))
    const app = createApp(fetch)

    const listResponse = await app.request(
      `/harness/v1/directories?path=${encodeURIComponent(directory)}`
    )
    expect(listResponse.status).toBe(200)
    const listing = (await listResponse.json()) as { home: string; data: unknown[] }
    expect(listing).toMatchObject({
      path: directory,
      parent: dirname(directory),
      data: [
        { name: 'Alpha', path: join(directory, 'Alpha') },
        { name: 'beta', path: join(directory, 'beta') },
      ],
    })
    expect(typeof listing.home).toBe('string')

    const createResponse = await app.request('/harness/v1/directories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ parent: directory, path: 'projects/app' }),
    })
    expect(createResponse.status).toBe(200)
    const created = (await createResponse.json()) as { name: string; path: string }
    expect(created).toEqual({ name: 'app', path: join(directory, 'projects', 'app') })
    expect(statSync(created.path).isDirectory()).toBe(true)

    const conflictResponse = await app.request('/harness/v1/directories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ parent: directory, path: 'projects/app' }),
    })
    expect(conflictResponse.status).toBe(409)
    expect(await conflictResponse.json()).toMatchObject({ error: { code: 'already_exists' } })

    const invalidResponse = await app.request('/harness/v1/directories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ parent: directory, path: '../escape' }),
    })
    expect(invalidResponse.status).toBe(400)
    expect(await invalidResponse.json()).toMatchObject({ error: { code: 'invalid_path' } })

    const missingResponse = await app.request(
      `/harness/v1/directories?path=${encodeURIComponent(join(directory, 'missing'))}`
    )
    expect(missingResponse.status).toBe(404)
    expect(await missingResponse.json()).toMatchObject({ error: { code: 'not_found' } })
  })

  it('prompts through the typed thread route', async () => {
    const inbox = {
      id: 'inbox1',
      sessionID: 's1',
      time: { created: 1 },
      type: 'user',
      payload: { text: 'hello' },
      delivery: 'queue',
    }
    const { fetch, requests } = createFakeFetch(() => jsonResponse({ data: inbox }))
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/threads/s1/prompt', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'hello' }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      id: 'inbox1',
      threadID: 's1',
      time: { created: 1 },
      type: 'user',
      payload: { text: 'hello' },
      delivery: 'queue',
    })
    expect(requests[0]?.method).toBe('POST')
    expect(requests[0]?.url.pathname).toBe('/api/session/s1/prompt')
    expect(JSON.parse(requests[0]?.body ?? '{}')).toEqual({
      text: 'hello',
      metadata: { clara: { origin: 'user' } },
    })
  })

  it('attributes unstamped subagent prompts to the parent agent', async () => {
    const message = (id: string, metadata?: Record<string, unknown>) => ({
      id,
      type: 'user',
      text: id,
      time: { created: 1 },
      ...(metadata ? { metadata } : {}),
    })
    const messages = [
      message('delegated'),
      message('typed', { clara: { origin: 'user' } }),
      message('automated', { source: 'clara', synthetic: true }),
    ]
    let session: Record<string, unknown> = { ...SESSION, parentID: 'parent' }
    const { fetch, requests } = createFakeFetch((request) => {
      switch (request.url.pathname) {
        case '/api/session/s1/message':
          return jsonResponse({ data: messages, cursor: {} })
        case '/api/session/s1/inbox':
          return jsonResponse({
            data: [
              {
                id: 'q1',
                sessionID: 's1',
                time: { created: 1 },
                type: 'user',
                payload: { text: 'queued' },
                delivery: 'queue',
              },
            ],
          })
        case '/api/session/s1':
          return jsonResponse({ data: session })
        default:
          return emptyResponse(404)
      }
    })
    const origins = async (app: ReturnType<typeof createApp>) => {
      const response = await app.request('/harness/v1/threads/s1/messages')
      const body = (await response.json()) as { data: { origin?: unknown }[] }
      return body.data.map((entry) => entry.origin)
    }

    const app = createApp(fetch)
    expect(await origins(app)).toEqual([{ kind: 'agent' }, undefined, undefined])
    expect(await (await app.request('/harness/v1/threads/s1/inbox')).json()).toMatchObject([
      { threadID: 's1', payload: { text: 'queued', origin: { kind: 'agent' } } },
    ])
    const lookups = requests.filter((request) => request.url.pathname === '/api/session/s1')
    expect(lookups).toHaveLength(1)

    session = { ...session, fork: { sessionID: 'parent', boundary: { type: 'end' } } }
    expect(await origins(createApp(fetch))).toEqual([undefined, undefined, undefined])
  })

  it('maps queued synthetic, compaction, and inbox records to Clara thread IDs', async () => {
    const synthetic = {
      id: 'm2',
      sessionID: 's1',
      time: { created: 2 },
      type: 'synthetic',
      payload: { text: 'keep going' },
      delivery: 'queue',
    }
    const compaction = {
      id: 'm3',
      sessionID: 's1',
      time: { created: 3 },
      type: 'compaction',
      payload: {},
      delivery: 'queue',
    }
    const user = {
      id: 'm4',
      sessionID: 's1',
      time: { created: 4 },
      type: 'user',
      payload: { text: 'queued' },
      delivery: 'steer',
    }
    const { fetch } = createFakeFetch((request) => {
      switch (request.url.pathname) {
        case '/api/session/s1/synthetic':
          return jsonResponse({ data: synthetic })
        case '/api/session/s1/compact':
          return jsonResponse({ data: compaction })
        case '/api/session/s1/inbox':
          return jsonResponse({ data: [user] })
        default:
          return emptyResponse(404)
      }
    })
    const app = createApp(fetch)

    const syntheticResponse = await app.request('/harness/v1/threads/s1/synthetic', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'keep going' }),
    })
    const compactionResponse = await app.request('/harness/v1/threads/s1/compact', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    const inboxResponse = await app.request('/harness/v1/threads/s1/inbox')

    for (const [response, expected] of [
      [syntheticResponse, synthetic],
      [compactionResponse, compaction],
    ] as const) {
      expect(response.status).toBe(200)
      const body = await response.json()
      const { sessionID, ...record } = expected
      void sessionID
      expect(body).toMatchObject({ ...record, threadID: 's1' })
      expect(body).not.toHaveProperty('sessionID')
    }
    expect(inboxResponse.status).toBe(200)
    const inbox = await inboxResponse.json()
    const { sessionID: _sessionID, ...inboxRecord } = user
    void _sessionID
    expect(inbox).toHaveLength(1)
    expect(inbox[0]).toMatchObject({ ...inboxRecord, threadID: 's1' })
    expect(inbox[0]).not.toHaveProperty('sessionID')
  })

  it('streams SDK events as SSE and cancels the upstream subscription', async () => {
    const encoder = new TextEncoder()
    const event = { id: 'e1', created: 1, type: 'thread.idle', data: { threadID: 's1' } }
    let upstreamSignal: AbortSignal | undefined
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined
    let resolveStream!: () => void
    const streamStarted = new Promise<void>((resolve) => {
      resolveStream = resolve
    })
    const { fetch } = createFakeFetch((request) => {
      upstreamSignal = request.signal
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            streamController = controller
            resolveStream()
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } }
      )
    })
    const app = createApp(fetch)
    const controller = new AbortController()

    const response = await app.request('/harness/v1/events', { signal: controller.signal })
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Expected an event stream')

    const decoder = new TextDecoder()
    await streamStarted
    streamController?.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
    // The initial comment still precedes the first event, but only once the
    // upstream has actually produced activity.
    expect(decoder.decode((await reader.read()).value)).toBe(':\n\n')
    expect(decoder.decode((await reader.read()).value)).toBe(`data: ${JSON.stringify(event)}\n\n`)

    controller.abort()
    await vi.waitFor(() => expect(upstreamSignal?.aborted).toBe(true))
    await reader.cancel().catch(() => undefined)
  })

  it('does not claim a live stream before the upstream reports activity', async () => {
    vi.useFakeTimers()
    try {
      const { fetch } = createFakeFetch(
        () =>
          new Response(new ReadableStream<Uint8Array>({ start() {} }), {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
      )
      const app = createApp(fetch)
      const controller = new AbortController()

      const response = await app.request('/harness/v1/events', { signal: controller.signal })
      const reader = response.body?.getReader()
      if (!reader) throw new Error('Expected an event stream')

      let received = false
      const pending = reader.read().then(() => {
        received = true
      })
      await vi.advanceTimersByTimeAsync(31_000)
      await Promise.resolve()
      expect(received).toBe(false)

      controller.abort()
      await reader.cancel().catch(() => undefined)
      await pending.catch(() => undefined)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps an idle upstream warm after its first activity', async () => {
    vi.useFakeTimers()
    try {
      const encoder = new TextEncoder()
      const event = { id: 'e1', created: 1, type: 'thread.idle', data: { threadID: 's1' } }
      let streamController: ReadableStreamDefaultController<Uint8Array> | undefined
      let resolveStream!: () => void
      const streamStarted = new Promise<void>((resolve) => {
        resolveStream = resolve
      })
      const { fetch } = createFakeFetch(
        () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                streamController = controller
                resolveStream()
              },
            }),
            { status: 200, headers: { 'content-type': 'text/event-stream' } }
          )
      )
      const app = createApp(fetch)
      const controller = new AbortController()

      const response = await app.request('/harness/v1/events', { signal: controller.signal })
      const reader = response.body?.getReader()
      if (!reader) throw new Error('Expected an event stream')
      const decoder = new TextDecoder()

      await streamStarted
      streamController?.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      expect(decoder.decode((await reader.read()).value)).toBe(':\n\n')
      expect(decoder.decode((await reader.read()).value)).toBe(`data: ${JSON.stringify(event)}\n\n`)

      const keepalive = reader.read()
      await vi.advanceTimersByTimeAsync(15_000)
      expect(decoder.decode((await keepalive).value)).toBe(':\n\n')

      controller.abort()
      await reader.cancel().catch(() => undefined)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ends the event stream on the old backend and reconnects on the new one', async () => {
    const configured = createEventBackend()
    const managed = createEventBackend()
    const switchable = createSwitchableAccess({
      configured: configured.fetch,
      managed: managed.fetch,
    })
    const app = createAdapterApp({ opencode: switchable.access, info: INFO })
    const controller = new AbortController()
    const decoder = new TextDecoder()

    const response = await app.request('/harness/v1/events', { signal: controller.signal })
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Expected an event stream')

    await configured.started
    expect(configured.requests).toHaveLength(1)
    expect(configured.requests[0]?.url.pathname).toBe('/api/event')
    expect(switchable.listeners).toBe(1)

    const first = { id: 'e1', created: 1, type: 'thread.idle', data: { threadID: 's1' } }
    configured.send(first)
    expect(decoder.decode((await reader.read()).value)).toBe(':\n\n')
    expect(decoder.decode((await reader.read()).value)).toBe(`data: ${JSON.stringify(first)}\n\n`)

    switchable.switchToManaged()

    await vi.waitFor(() => expect(configured.signal?.aborted).toBe(true))
    await expect(reader.read()).resolves.toEqual({ done: true, value: undefined })
    expect(switchable.listeners).toBe(0)
    expect(managed.requests).toHaveLength(0)

    const reconnectController = new AbortController()
    const reconnected = await app.request('/harness/v1/events', {
      signal: reconnectController.signal,
    })
    const reconnectReader = reconnected.body?.getReader()
    if (!reconnectReader) throw new Error('Expected an event stream')

    await managed.started
    expect(managed.requests).toHaveLength(1)
    expect(configured.requests).toHaveLength(1)
    expect(switchable.listeners).toBe(1)

    const second = { id: 'e2', created: 2, type: 'thread.idle', data: { threadID: 's2' } }
    managed.send(second)
    expect(decoder.decode((await reconnectReader.read()).value)).toBe(':\n\n')
    expect(decoder.decode((await reconnectReader.read()).value)).toBe(
      `data: ${JSON.stringify(second)}\n\n`
    )

    reconnectController.abort()
    await vi.waitFor(() => expect(managed.signal?.aborted).toBe(true))
    await reconnectReader.cancel().catch(() => undefined)
    await vi.waitFor(() => expect(switchable.listeners).toBe(0))
  })

  it('unsubscribes the backend change listener when the stream is cancelled or closed', async () => {
    const configured = createEventBackend()
    const managed = createEventBackend()
    const switchable = createSwitchableAccess({
      configured: configured.fetch,
      managed: managed.fetch,
    })
    const app = createAdapterApp({ opencode: switchable.access, info: INFO })
    const controller = new AbortController()

    const response = await app.request('/harness/v1/events', { signal: controller.signal })
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Expected an event stream')

    await configured.started
    expect(switchable.listeners).toBe(1)

    await reader.cancel()
    await vi.waitFor(() => expect(configured.signal?.aborted).toBe(true))
    await vi.waitFor(() => expect(switchable.listeners).toBe(0))
    expect(switchable.unsubscribeCalls).toBe(1)

    // Switching after teardown must not reach the removed listener or open a new
    // upstream connection.
    switchable.switchToManaged()
    expect(managed.requests).toHaveLength(0)
    expect(switchable.listeners).toBe(0)
    expect(switchable.unsubscribeCalls).toBe(1)

    const upstream = createEventBackend()
    const closing = createSwitchableAccess({
      configured: upstream.fetch,
      managed: managed.fetch,
    })
    const closingApp = createAdapterApp({ opencode: closing.access, info: INFO })
    const closingController = new AbortController()
    const closingResponse = await closingApp.request('/harness/v1/events', {
      signal: closingController.signal,
    })
    const closingReader = closingResponse.body?.getReader()
    if (!closingReader) throw new Error('Expected an event stream')

    await upstream.started
    expect(closing.listeners).toBe(1)
    upstream.close()
    await expect(closingReader.read()).resolves.toEqual({ done: true, value: undefined })
    await vi.waitFor(() => expect(closing.listeners).toBe(0))
    expect(closing.unsubscribeCalls).toBe(1)
  })

  it('runs git log through the SDK shell methods and cleans up', async () => {
    const record = [
      'abc1234',
      'Ada',
      'ada@example.com',
      '2026-01-01T00:00:00.000Z',
      'feat: one',
      'body',
    ].join('\x1f')
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/shell' && request.method === 'POST') {
        return jsonResponse({
          location: { directory: '/repo' },
          data: shell({ status: 'running' }),
        })
      }
      if (request.url.pathname === '/api/shell/sh1' && request.method === 'GET') {
        return jsonResponse({
          location: { directory: '/repo' },
          data: shell({ status: 'exited', exit: 0 }),
        })
      }
      if (request.url.pathname === '/api/shell/sh1/output') {
        return jsonResponse({
          location: { directory: '/repo' },
          data: { output: `${record}\x1e`, cursor: 0, size: 1, truncated: false },
        })
      }
      if (request.url.pathname === '/api/shell/sh1' && request.method === 'DELETE') {
        return emptyResponse()
      }
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/git/log?directory=%2Frepo&base=abc1234')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      {
        hash: 'abc1234',
        authorName: 'Ada',
        authorEmail: 'ada@example.com',
        authoredAt: '2026-01-01T00:00:00.000Z',
        subject: 'feat: one',
        body: 'body',
      },
    ])
    expect(requests.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'POST /api/shell',
      'GET /api/shell/sh1',
      'GET /api/shell/sh1/output',
      'DELETE /api/shell/sh1',
    ])
    expect(requests[0]?.body).toContain('git log abc1234..HEAD -n 10')
  })

  it('cleans up the shell even when git log fails', async () => {
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/shell') {
        return jsonResponse({
          location: { directory: '/repo' },
          data: shell({ status: 'exited', exit: 1 }),
        })
      }
      if (request.url.pathname === '/api/shell/sh1/output') {
        return jsonResponse({
          location: { directory: '/repo' },
          data: { output: 'fatal: bad revision\n', cursor: 0, size: 1, truncated: false },
        })
      }
      if (request.url.pathname === '/api/shell/sh1') return emptyResponse()
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/git/log?directory=%2Frepo&base=abc1234')

    expect(response.status).toBe(500)
    expect(requests.some((request) => request.method === 'DELETE')).toBe(true)
  })

  it('returns no VCS summary when OpenCode reports no provider', async () => {
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs' && request.method === 'GET') {
        return jsonResponse({
          location: { directory: '/repo' },
          data: { branch: {} },
        })
      }
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/vcs/summary?directory=%2Frepo')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ location: { directory: '/repo' }, data: null })
    expect(requests.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'GET /api/vcs',
    ])
  })

  it('summarizes a clean repository with base and ahead/behind counts through the shell', async () => {
    const location = { directory: '/repo' }
    const base = {
      name: 'main',
      ref: '0123456789abcdef0123456789abcdef01234567',
      source: 'default',
    }
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { provider: 'git', branch: { current: 'feat/vcs', default: 'main' } },
        })
      }
      if (request.url.pathname === '/api/vcs/base' && request.method === 'GET') {
        return jsonResponse({ location, data: base })
      }
      if (request.url.pathname === '/api/vcs/status' && request.method === 'GET') {
        return jsonResponse({ location, data: [] })
      }
      if (request.url.pathname === '/api/shell' && request.method === 'POST') {
        return jsonResponse({ location, data: shell({ status: 'running' }) })
      }
      if (request.url.pathname === '/api/shell/sh1' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: shell({ status: 'exited', exit: 0 }),
        })
      }
      if (request.url.pathname === '/api/shell/sh1/output') {
        return jsonResponse({
          location,
          data: { output: '3\n', cursor: 0, size: 2, truncated: false },
        })
      }
      if (request.url.pathname === '/api/shell/sh1' && request.method === 'DELETE') {
        return emptyResponse()
      }
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/vcs/summary?directory=%2Frepo')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location: { directory: '/repo' },
      data: {
        provider: 'git',
        branch: { current: 'feat/vcs', default: 'main' },
        base,
        dirty: false,
        changedFiles: 0,
        ahead: 3,
        behind: 3,
        worktreeName: null,
        remote: null,
      },
    })
    const shellCreates = requests.filter(
      (request) => request.method === 'POST' && request.url.pathname === '/api/shell'
    )
    expect(
      shellCreates.some((request) =>
        request.body?.includes(`git rev-list --count ${base.ref}..HEAD`)
      )
    ).toBe(true)
    expect(
      shellCreates.some((request) => request.body?.includes('git rev-list --count HEAD..main'))
    ).toBe(true)
    expect(shellCreates.some((request) => request.body?.includes('__CLARA_VCS_REF__'))).toBe(true)
    expect(
      requests.some(
        (request) => request.method === 'DELETE' && request.url.pathname === '/api/shell/sh1'
      )
    ).toBe(true)
  })

  it('returns a dirty summary with null ahead and behind when there is no base', async () => {
    const location = { directory: '/repo' }
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { provider: 'git', branch: { current: 'main' } },
        })
      }
      if (request.url.pathname === '/api/vcs/base' && request.method === 'GET') {
        return jsonResponse({ location, data: null })
      }
      if (request.url.pathname === '/api/vcs/status' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: [{ file: 'src/app.ts', additions: 2, deletions: 1, status: 'modified' }],
        })
      }
      if (request.url.pathname === '/api/shell' && request.method === 'POST') {
        return jsonResponse({ location, data: shell({ status: 'exited', exit: 0 }) })
      }
      if (request.url.pathname === '/api/shell/sh1/output') {
        return jsonResponse({
          location,
          data: { output: '', cursor: 0, size: 0, truncated: false },
        })
      }
      if (request.url.pathname === '/api/shell/sh1' && request.method === 'DELETE') {
        return emptyResponse()
      }
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/vcs/summary?directory=%2Frepo')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location: { directory: '/repo' },
      data: {
        provider: 'git',
        branch: { current: 'main' },
        base: null,
        dirty: true,
        changedFiles: 1,
        ahead: null,
        behind: null,
        worktreeName: null,
        remote: null,
      },
    })
    expect(
      requests.some(
        (request) => request.method === 'POST' && request.body?.includes('git rev-list') === true
      )
    ).toBe(false)
  })

  it('adds detached, worktree, remote, and changed-file summary details', async () => {
    const location = { directory: '/work/wt-name' }
    const base = {
      name: 'main',
      ref: '0123456789abcdef0123456789abcdef01234567',
      source: 'default',
    }
    let shellCalls = 0
    const detailsOutput = [
      '__CLARA_VCS_REF__',
      'HEAD',
      '__CLARA_VCS_HEAD__',
      '9f4c2a1',
      '__CLARA_VCS_SYMBOLIC__',
      '__CLARA_VCS_TOP__',
      '/work/wt-name',
      '__CLARA_VCS_GITDIR__',
      '/main/.git/worktrees/wt-name',
      '__CLARA_VCS_COMMON__',
      '/main/.git',
      '__CLARA_VCS_UPSTREAM__',
      'origin/topic',
      '__CLARA_VCS_REMOTES__',
      'origin\tgit@github.com:kalenmike/clara.git (fetch)',
      'origin\tgit@github.com:kalenmike/clara.git (push)',
      '__CLARA_VCS_DONE__',
    ].join('\n')
    const { fetch } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { provider: 'git', branch: { default: 'main' } },
        })
      }
      if (request.url.pathname === '/api/vcs/base' && request.method === 'GET') {
        return jsonResponse({ location, data: base })
      }
      if (request.url.pathname === '/api/vcs/status' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: [{ file: 'src/app.ts', additions: 1, deletions: 0, status: 'added' }],
        })
      }
      if (request.url.pathname === '/api/shell' && request.method === 'POST') {
        shellCalls += 1
        return jsonResponse({ location, data: shell({ status: 'running' }) })
      }
      if (request.url.pathname === '/api/shell/sh1' && request.method === 'GET') {
        return jsonResponse({ location, data: shell({ status: 'exited', exit: 0 }) })
      }
      if (request.url.pathname === '/api/shell/sh1/output') {
        return jsonResponse({
          location,
          data: {
            output: shellCalls === 1 ? detailsOutput : '2\n',
            cursor: 0,
            size: 1,
            truncated: false,
          },
        })
      }
      if (request.url.pathname === '/api/shell/sh1' && request.method === 'DELETE') {
        return emptyResponse()
      }
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request(
      `/harness/v1/vcs/summary?directory=${encodeURIComponent('/work/wt-name')}`
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location,
      data: {
        provider: 'git',
        branch: { default: 'main', detached: '9f4c2a1' },
        base,
        dirty: true,
        changedFiles: 1,
        ahead: 2,
        behind: 2,
        worktreeName: 'wt-name',
        remote: {
          name: 'origin',
          fetch: 'git@github.com:kalenmike/clara.git',
          push: 'git@github.com:kalenmike/clara.git',
        },
      },
    })
  })

  it('keeps status failures nullable and treats a failed rev-list as unknown ahead', async () => {
    const location = { directory: '/repo' }
    const base = {
      name: 'main',
      ref: '0123456789abcdef0123456789abcdef01234567',
      source: 'default',
    }
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { provider: 'git', branch: { current: 'feat/vcs' } },
        })
      }
      if (request.url.pathname === '/api/vcs/base' && request.method === 'GET') {
        return jsonResponse({ location, data: base })
      }
      if (request.url.pathname === '/api/vcs/status' && request.method === 'GET') {
        return jsonResponse({ _tag: 'UnknownError', message: 'status failed' }, 500)
      }
      if (request.url.pathname === '/api/shell' && request.method === 'POST') {
        return jsonResponse({
          location,
          data: shell({ status: 'exited', exit: 1 }),
        })
      }
      if (request.url.pathname === '/api/shell/sh1/output') {
        return jsonResponse({
          location,
          data: { output: 'fatal: bad revision\n', cursor: 0, size: 1, truncated: false },
        })
      }
      if (request.url.pathname === '/api/shell/sh1' && request.method === 'DELETE') {
        return emptyResponse()
      }
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/vcs/summary?directory=%2Frepo')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location: { directory: '/repo' },
      data: {
        provider: 'git',
        branch: { current: 'feat/vcs' },
        base,
        dirty: null,
        changedFiles: null,
        ahead: null,
        behind: null,
        worktreeName: null,
        remote: null,
      },
    })
    expect(requests.some((request) => request.method === 'DELETE')).toBe(true)
  })

  it('does not embed a non-hex base ref in a shell command', async () => {
    const location = { directory: '/repo' }
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { provider: 'git', branch: { current: 'main' } },
        })
      }
      if (request.url.pathname === '/api/vcs/base' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { name: 'main', ref: 'main; rm -rf /', source: 'default' },
        })
      }
      if (request.url.pathname === '/api/vcs/status' && request.method === 'GET') {
        return jsonResponse({ location, data: [] })
      }
      if (request.url.pathname === '/api/shell' && request.method === 'POST') {
        return jsonResponse({ location, data: shell({ status: 'exited', exit: 0 }) })
      }
      if (request.url.pathname === '/api/shell/sh1/output') {
        return jsonResponse({
          location,
          data: { output: '', cursor: 0, size: 0, truncated: false },
        })
      }
      if (request.url.pathname === '/api/shell/sh1' && request.method === 'DELETE') {
        return emptyResponse()
      }
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/vcs/summary?directory=%2Frepo')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location: { directory: '/repo' },
      data: {
        provider: 'git',
        branch: { current: 'main' },
        base: null,
        dirty: false,
        changedFiles: 0,
        ahead: null,
        behind: null,
        worktreeName: null,
        remote: null,
      },
    })
    const shellCreates = requests.filter(
      (request) => request.method === 'POST' && request.url.pathname === '/api/shell'
    )
    expect(shellCreates.some((request) => request.body?.includes('main; rm -rf /'))).toBe(false)
    expect(shellCreates.some((request) => request.body?.includes(`git rev-list --count`))).toBe(
      false
    )
  })

  it('resolves a symbolic OpenCode base ref to a commit before counting ahead and behind', async () => {
    const location = { directory: '/repo' }
    const commit = 'abcdef1234567890abcdef1234567890abcdef12'
    const shellMock = createShellController(location)
    const { fetch, requests } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { provider: 'git', branch: { current: 'feat/vcs', default: 'main' } },
        })
      }
      if (request.url.pathname === '/api/vcs/base' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { name: 'main', ref: 'refs/remotes/origin/main', source: 'default' },
        })
      }
      if (request.url.pathname === '/api/vcs/status' && request.method === 'GET') {
        return jsonResponse({ location, data: [] })
      }
      const shellResponse = shellMock.respond(request, (command) => {
        if (command === 'git merge-base HEAD refs/remotes/origin/main') {
          return { output: `${commit}\n` }
        }
        if (command === `git rev-list --count ${commit}..HEAD`) return { output: '4\n' }
        if (command === 'git rev-list --count HEAD..main') return { output: '2\n' }
        if (command.includes('__CLARA_VCS_REF__')) return { output: '' }
        return { output: '', exit: 1 }
      })
      if (shellResponse) return shellResponse
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/vcs/summary?directory=%2Frepo')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location,
      data: {
        provider: 'git',
        branch: { current: 'feat/vcs', default: 'main' },
        base: { name: 'main', ref: commit, source: 'default' },
        dirty: false,
        changedFiles: 0,
        ahead: 4,
        behind: 2,
        worktreeName: null,
        remote: null,
      },
    })
    expect(shellMock.commands).toContain('git merge-base HEAD refs/remotes/origin/main')
    expect(shellMock.commands).toContain(`git rev-list --count ${commit}..HEAD`)
    expect(shellMock.commands).toContain('git rev-list --count HEAD..main')
    const shellCommands = requests
      .filter((request) => request.method === 'POST' && request.url.pathname === '/api/shell')
      .map((request) => (JSON.parse(request.body ?? '{}') as { command?: string }).command ?? '')
    expect(shellCommands).toContain('git merge-base HEAD refs/remotes/origin/main')
    expect(shellCommands).not.toContain('git rev-list --count refs/remotes/origin/main..HEAD')
  })

  it('counts against the local base branch instead of the remote copy OpenCode reports', async () => {
    const location = { directory: '/repo' }
    const commit = 'abcdef1234567890abcdef1234567890abcdef12'
    const shellMock = createShellController(location)
    const { fetch } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { provider: 'git', branch: { current: 'feat/vcs', default: 'main' } },
        })
      }
      if (request.url.pathname === '/api/vcs/base' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { name: 'main', ref: 'refs/remotes/origin/main', source: 'default' },
        })
      }
      if (request.url.pathname === '/api/vcs/status' && request.method === 'GET') {
        return jsonResponse({ location, data: [] })
      }
      const shellResponse = shellMock.respond(request, (command) => {
        if (command === gitLocalBaseCommand()) {
          return {
            output: [
              '__CLARA_BASE_CURRENT__',
              'feat/vcs',
              '__CLARA_BASE_BRANCHES__',
              'feat/vcs',
              'main',
              '__CLARA_BASE_CREATED__',
              '__CLARA_BASE_SWITCHES__',
              '__CLARA_BASE_PRIMARY__',
              '__CLARA_BASE_DONE__',
            ].join('\n'),
          }
        }
        if (command === 'git merge-base HEAD refs/heads/main') return { output: `${commit}\n` }
        if (command === `git rev-list --count ${commit}..HEAD`) return { output: '0\n' }
        if (command === 'git rev-list --count HEAD..main') return { output: '6\n' }
        return { output: '', exit: 1 }
      })
      if (shellResponse) return shellResponse
      return jsonResponse({ message: 'unexpected request' }, 500)
    })

    const response = await createApp(fetch).request('/harness/v1/vcs/summary?directory=%2Frepo')

    expect(await response.json()).toMatchObject({
      data: { base: { name: 'main', ref: commit }, ahead: 0, behind: 6 },
    })
    expect(shellMock.commands).not.toContain('git merge-base HEAD refs/remotes/origin/main')
  })

  it('falls back to the default branch when OpenCode cannot supply a base', async () => {
    const location = { directory: '/repo' }
    const commit = '1234567890abcdef1234567890abcdef12345678'
    const shellMock = createShellController(location)
    const { fetch } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { provider: 'git', branch: { current: 'feat/vcs', default: 'main' } },
        })
      }
      if (request.url.pathname === '/api/vcs/base' && request.method === 'GET') {
        return jsonResponse(
          { error: { code: 'vcs_base_unavailable', message: 'Choose a review base' } },
          503
        )
      }
      if (request.url.pathname === '/api/vcs/status' && request.method === 'GET') {
        return jsonResponse({ location, data: [] })
      }
      const shellResponse = shellMock.respond(request, (command) => {
        if (command === 'git merge-base HEAD main') return { output: `${commit}\n` }
        if (command === `git rev-list --count ${commit}..HEAD`) return { output: '5\n' }
        if (command === 'git rev-list --count HEAD..main') return { output: '1\n' }
        if (command.includes('__CLARA_VCS_REF__')) return { output: '' }
        return { output: '', exit: 1 }
      })
      if (shellResponse) return shellResponse
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/vcs/summary?directory=%2Frepo')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location,
      data: {
        provider: 'git',
        branch: { current: 'feat/vcs', default: 'main' },
        base: { name: 'main', ref: commit, source: 'default' },
        dirty: false,
        changedFiles: 0,
        ahead: 5,
        behind: 1,
        worktreeName: null,
        remote: null,
      },
    })
    expect(shellMock.commands).toContain('git merge-base HEAD main')
    expect(shellMock.commands).toContain(`git rev-list --count ${commit}..HEAD`)
    expect(shellMock.commands).toContain('git rev-list --count HEAD..main')
  })

  it('normalizes the VCS base route to a commit hash', async () => {
    const location = { directory: '/repo' }
    const commit = 'fedcba9876543210fedcba9876543210fedcba98'
    const shellMock = createShellController(location)
    const { fetch } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs/base' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { name: 'main', ref: 'refs/heads/main', source: 'default' },
        })
      }
      const shellResponse = shellMock.respond(request, (command) => {
        if (command === 'git merge-base HEAD refs/heads/main') return { output: `${commit}\n` }
        return { output: '', exit: 1 }
      })
      if (shellResponse) return shellResponse
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/vcs/base?directory=%2Frepo')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location,
      data: { name: 'main', ref: commit, source: 'default' },
    })
    expect(shellMock.commands).toContain('git merge-base HEAD refs/heads/main')
  })

  it('falls back to the default branch on the VCS base route when OpenCode fails', async () => {
    const location = { directory: '/repo' }
    const commit = '00112233445566778899aabbccddeeff00112233'
    const shellMock = createShellController(location)
    const { fetch } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/vcs/base' && request.method === 'GET') {
        return jsonResponse(
          { error: { code: 'vcs_base_unavailable', message: 'Choose a review base' } },
          503
        )
      }
      if (request.url.pathname === '/api/vcs' && request.method === 'GET') {
        return jsonResponse({
          location,
          data: { provider: 'git', branch: { current: 'feat/vcs', default: 'main' } },
        })
      }
      const shellResponse = shellMock.respond(request, (command) => {
        if (command === 'git merge-base HEAD main') return { output: `${commit}\n` }
        return { output: '', exit: 1 }
      })
      if (shellResponse) return shellResponse
      return jsonResponse({ message: 'unexpected request' }, 500)
    })
    const app = createApp(fetch)

    const response = await app.request('/harness/v1/vcs/base?directory=%2Frepo')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location,
      data: { name: 'main', ref: commit, source: 'default' },
    })
    expect(shellMock.commands).toContain('git merge-base HEAD main')
  })
})

function createApp(fetch: typeof globalThis.fetch) {
  return createAdapterApp({
    opencode: new OpenCodeGateway({ url: 'http://opencode.test', fetch }),
    info: INFO,
  })
}

function createEventBackend() {
  const encoder = new TextEncoder()
  let signal: AbortSignal | undefined
  let streamController: ReadableStreamDefaultController<Uint8Array> | undefined
  let resolveStarted!: () => void
  const started = new Promise<void>((resolve) => {
    resolveStarted = resolve
  })
  const { fetch, requests } = createFakeFetch((request) => {
    signal = request.signal
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller
          resolveStarted()
          request.signal?.addEventListener(
            'abort',
            () => {
              try {
                controller.error(new Error('Aborted'))
              } catch {
                // The stream may already be closed.
              }
            },
            { once: true }
          )
        },
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } }
    )
  })
  return {
    fetch,
    requests,
    get signal() {
      return signal
    },
    started,
    send(event: unknown) {
      streamController?.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
    },
    close() {
      try {
        streamController?.close()
      } catch {
        // The stream may already be closed.
      }
    },
  }
}

function createSwitchableAccess(fetches: {
  configured: typeof globalThis.fetch
  managed: typeof globalThis.fetch
}) {
  const configuredBackend: OpenCodeBackend = {
    mode: 'configured',
    url: 'http://configured.test',
  }
  const managedBackend: OpenCodeBackend = {
    mode: 'managed',
    url: 'http://managed.test',
    pid: 42,
  }
  const configured = new OpenCodeGateway({
    url: configuredBackend.url,
    fetch: fetches.configured,
    mode: configuredBackend.mode,
  })
  const managed = new OpenCodeGateway({
    url: managedBackend.url,
    fetch: fetches.managed,
    mode: managedBackend.mode,
    ...(managedBackend.pid === undefined ? {} : { pid: managedBackend.pid }),
  })
  const listeners = new Set<OpenCodeBackendChangeListener>()
  let active = configured
  let generation = 1
  let unsubscribeCalls = 0
  const access: OpenCodeAccess = {
    get client() {
      return active.client
    },
    get activeBackend() {
      return active === configured ? configuredBackend : managedBackend
    },
    onBackendChange(listener) {
      listeners.add(listener)
      return () => {
        unsubscribeCalls += 1
        listeners.delete(listener)
      }
    },
    probe: (timeoutMs, options) => active.probe(timeoutMs, options),
    reload: (timeoutMs) => active.reload(timeoutMs),
    usageLimits: (input) => active.usageLimits(input),
  }
  return {
    access,
    get listeners() {
      return listeners.size
    },
    get unsubscribeCalls() {
      return unsubscribeCalls
    },
    switchToManaged() {
      if (active === managed) return
      active = managed
      const change: OpenCodeBackendChange = {
        generation: (generation += 1),
        previous: configuredBackend,
        current: managedBackend,
      }
      for (const listener of [...listeners]) listener(change)
    },
  }
}

function shell(input: { id?: string; status: 'running' | 'exited'; exit?: number }) {
  return {
    id: input.id ?? 'sh1',
    status: input.status,
    command: 'git log',
    cwd: '/repo',
    shell: 'bash',
    file: '/tmp/shell',
    metadata: {},
    time: { started: 1 },
    ...(input.exit === undefined ? {} : { exit: input.exit }),
  }
}

function createShellController(location: { directory: string }) {
  let count = 0
  const jobs = new Map<string, { output: string; exit: number }>()
  const commands: string[] = []
  return {
    commands,
    respond(
      request: CapturedRequest,
      resolve: (command: string) => { output: string; exit?: number }
    ): Response | undefined {
      if (request.url.pathname === '/api/shell' && request.method === 'POST') {
        const parsed = JSON.parse(request.body ?? '{}') as { command?: string }
        const command = parsed.command ?? ''
        commands.push(command)
        const id = `sh${(count += 1)}`
        const result = resolve(command)
        jobs.set(id, { output: result.output, exit: result.exit ?? 0 })
        return jsonResponse({
          location,
          data: shell({ id, status: 'exited', exit: result.exit ?? 0 }),
        })
      }
      const shellPath = /^\/api\/shell\/([^/]+)(\/output)?$/.exec(request.url.pathname)
      if (!shellPath) return undefined
      const id = shellPath[1] ?? ''
      const job = jobs.get(id)
      if (shellPath[2]) {
        return jsonResponse({
          location,
          data: {
            output: job?.output ?? '',
            cursor: 0,
            size: (job?.output ?? '').length,
            truncated: false,
          },
        })
      }
      if (request.method === 'DELETE') return emptyResponse()
      if (request.method === 'GET') {
        return jsonResponse({
          location,
          data: shell({ id, status: 'exited', exit: job?.exit ?? 0 }),
        })
      }
      return jsonResponse({ message: 'unexpected request' }, 500)
    },
  }
}
