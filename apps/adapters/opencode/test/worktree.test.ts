import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { linkThreadWorktree, unlinkThreadWorktree } from '@clara/adapter-runtime'
import { createAdapterApp } from '../src/handler.ts'
import { OpenCodeGateway } from '../src/opencode.ts'
import {
  createEventBackend,
  createFakeFetch,
  createSseReader,
  emptyResponse,
  jsonResponse,
} from './fake-opencode.ts'

const INFO = {
  protocol: 3,
  adapter: { name: 'opencode', version: '0.1.0' },
  harness: { kind: 'opencode', version: '2.1.1' },
  capabilities: { threads: true },
}

function createApp(fetch: typeof globalThis.fetch) {
  return createAdapterApp({
    opencode: new OpenCodeGateway({ url: 'http://opencode.test', fetch }),
    info: INFO,
  })
}

function repository() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'clara-opencode-worktree-')))
  const repo = join(root, 'repo')
  const worktree = join(root, 'worktrees', 'fix')
  mkdirSync(repo)
  mkdirSync(dirname(worktree), { recursive: true })
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
  git('init', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  git('commit', '--allow-empty', '-m', 'initial')
  git('worktree', 'add', '-b', 'task/fix', worktree)
  return { root, repo, worktree, git }
}

function session(id: string, directory: string) {
  return {
    id,
    projectID: 'p1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory },
  }
}

function sessionEvent(
  type: string,
  id: string,
  directory: string,
  data: Record<string, unknown> = {}
) {
  return {
    id,
    created: Number(id.slice(1)),
    type,
    location: { directory },
    data: { sessionID: 's1', ...data },
  }
}

describe('OpenCode thread worktrees', () => {
  it('reports a linked worktree on thread routes while the session stays in main', async () => {
    const { repo, worktree } = repository()
    linkThreadWorktree(worktree, 's1')
    let current = session('s1', repo)
    const { fetch } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/session' && request.method === 'GET') {
        return jsonResponse({ data: [current], cursor: {} })
      }
      if (request.url.pathname === '/api/session' && request.method === 'POST') {
        return jsonResponse({ data: current })
      }
      if (request.url.pathname === '/api/session/s1' && request.method === 'GET') {
        return jsonResponse({ data: current })
      }
      if (request.url.pathname === '/api/session/s1/fork' && request.method === 'POST') {
        return jsonResponse({ data: current })
      }
      if (request.url.pathname === '/api/agent') return jsonResponse({ data: [] })
      return emptyResponse(404)
    })
    const app = createApp(fetch)

    const fetched = await app.request('/harness/v1/threads/s1')
    expect(fetched.status).toBe(200)
    expect(await fetched.json()).toMatchObject({
      id: 's1',
      location: { directory: repo },
      worktree: { directory: worktree },
    })

    const listed = await app.request('/harness/v1/threads')
    expect(listed.status).toBe(200)
    expect(await listed.json()).toMatchObject({
      data: [{ id: 's1', worktree: { directory: worktree } }],
    })

    const created = await app.request('/harness/v1/threads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'New',
        location: { directory: repo },
        model: { id: 'chosen', providerID: 'p1' },
      }),
    })
    expect(created.status).toBe(200)
    expect(await created.json()).toMatchObject({
      id: 's1',
      location: { directory: repo },
      worktree: { directory: worktree },
    })

    current = session('s2', repo)
    linkThreadWorktree(worktree, 's2')
    const forked = await app.request('/harness/v1/threads/s1/fork', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(forked.status).toBe(200)
    expect(await forked.json()).toMatchObject({
      id: 's2',
      location: { directory: repo },
      worktree: { directory: worktree },
    })
  })

  it('uses the session location in a worktree and reports it again after moving to main', async () => {
    const { repo, worktree } = repository()
    linkThreadWorktree(worktree, 's1')
    let current = session('s1', worktree)
    const { fetch } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/session/s1' && request.method === 'GET') {
        return jsonResponse({ data: current })
      }
      if (request.url.pathname === '/api/agent') return jsonResponse({ data: [] })
      return emptyResponse(404)
    })
    const app = createApp(fetch)

    const inWorktree = await app.request('/harness/v1/threads/s1')
    expect(inWorktree.status).toBe(200)
    const inWorktreeBody = (await inWorktree.json()) as Record<string, unknown>
    expect(inWorktreeBody).toMatchObject({ location: { directory: worktree } })
    expect(inWorktreeBody).not.toHaveProperty('worktree')

    current = session('s1', repo)
    const backInMain = await app.request('/harness/v1/threads/s1')
    expect(await backInMain.json()).toMatchObject({
      location: { directory: repo },
      worktree: { directory: worktree },
    })

    unlinkThreadWorktree(worktree, 's1')
    const unlinked = await app.request('/harness/v1/threads/s1')
    const unlinkedBody = (await unlinked.json()) as Record<string, unknown>
    expect(unlinkedBody).toMatchObject({ location: { directory: repo } })
    expect(unlinkedBody).not.toHaveProperty('worktree')
  })

  it('finds artifacts in the linked worktree while the session stays in main', async () => {
    const { repo, worktree } = repository()
    mkdirSync(join(worktree, 'docs'))
    const report = join(worktree, 'docs', 'report.md')
    writeFileSync(report, '# Report\n')
    linkThreadWorktree(worktree, 's1')
    const message = {
      id: 'm1',
      type: 'assistant',
      time: { created: 1 },
      agent: 'build',
      model: { id: 'm', providerID: 'p' },
      content: [{ type: 'text', text: 'See [report](docs/report.md).' }],
    }
    const { fetch } = createFakeFetch((request) => {
      if (request.url.pathname === '/api/session/s1') {
        return jsonResponse({ data: session('s1', repo) })
      }
      if (request.url.pathname === '/api/session/s1/message') {
        return jsonResponse({ data: [message], cursor: {} })
      }
      return jsonResponse({ message: 'unexpected request' }, 500)
    })

    const response = await createApp(fetch).request('/harness/v1/threads/s1/artifacts')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      data: [{ path: report, mime: 'text/markdown' }],
    })
  })

  it('emits thread.worktree.changed when a linked worktree appears and is removed', async () => {
    const { repo, worktree, git } = repository()
    const backend = createEventBackend()
    const app = createApp(backend.fetch)
    const controller = new AbortController()
    const response = await app.request('/harness/v1/events', { signal: controller.signal })
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Expected an event stream')
    const events = createSseReader(reader)
    await backend.started

    backend.send(sessionEvent('session.idle', 'e1', repo))
    expect((await events.next()).type).toBe('thread.idle')

    linkThreadWorktree(worktree, 's1')
    const toolData = { assistantMessageID: 'm1', id: 't1', content: [], executed: true }
    backend.send(sessionEvent('session.tool.success', 'e2', repo, toolData))
    expect((await events.next()).type).toBe('thread.tool.success')
    expect(await events.next()).toEqual({
      type: 'thread.worktree.changed',
      created: expect.any(Number),
      data: { threadID: 's1', worktree: { directory: worktree } },
    })

    // Repeating the same state must not emit a second synthetic event.
    backend.send(sessionEvent('session.tool.success', 'e3', repo, toolData))
    expect((await events.next()).type).toBe('thread.tool.success')

    git('worktree', 'remove', worktree)
    backend.send(sessionEvent('session.idle', 'e4', repo))
    expect((await events.next()).type).toBe('thread.idle')
    expect(await events.next()).toMatchObject({
      type: 'thread.worktree.changed',
      data: { threadID: 's1', worktree: null },
    })

    controller.abort()
    await vi.waitFor(() => expect(backend.signal?.aborted).toBe(true))
    await reader.cancel().catch(() => undefined)
  })

  it('tracks a session moved back to main using the event data location', async () => {
    const { repo, worktree } = repository()
    linkThreadWorktree(worktree, 's1')
    const backend = createEventBackend()
    const app = createApp(backend.fetch)
    const controller = new AbortController()
    const response = await app.request('/harness/v1/events', { signal: controller.signal })
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Expected an event stream')
    const events = createSseReader(reader)
    await backend.started

    backend.send({
      id: 'e1',
      created: 1,
      type: 'session.moved',
      location: { directory: worktree },
      data: {
        sessionID: 's1',
        projectID: 'p1',
        location: { directory: worktree },
      },
    })
    expect((await events.next()).type).toBe('thread.moved')

    backend.send({
      id: 'e2',
      created: 2,
      type: 'session.moved',
      location: { directory: repo },
      data: {
        sessionID: 's1',
        projectID: 'p1',
        location: { directory: repo },
      },
    })
    expect((await events.next()).type).toBe('thread.moved')
    expect(await events.next()).toMatchObject({
      type: 'thread.worktree.changed',
      data: { threadID: 's1', worktree: { directory: worktree } },
    })

    controller.abort()
    await vi.waitFor(() => expect(backend.signal?.aborted).toBe(true))
    await reader.cancel().catch(() => undefined)
  })
})
