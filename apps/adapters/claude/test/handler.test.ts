import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createAdapterApp } from '../src/handler.ts'
import { EventBus } from '../src/events.ts'
import { ThreadService } from '../src/threads.ts'
import { ClaudeRuntime } from '../src/runtime.ts'
import { ThreadStore } from '../src/store.ts'
import { FakeClaudeGateway } from './fake-claude.ts'

const INFO = {
  protocol: 3,
  adapter: { name: 'claude', version: '0.1.0' },
  harness: { kind: 'claude', version: '2.1.325' },
  capabilities: { threads: true },
}

function fixture(gateway = new FakeClaudeGateway()) {
  const store = new ThreadStore(join(tmpdir(), `clara-claude-${randomUUID()}.json`))
  const events = new EventBus()
  const threads = new ThreadService(gateway, store, '0.1.0', (event) => events.publish(event))
  const runtime = new ClaudeRuntime(gateway, threads, events, {})
  return {
    gateway,
    store,
    threads,
    app: createAdapterApp({ claude: gateway, threads, runtime, info: INFO, events }),
  }
}

describe('Claude adapter handler', () => {
  it('returns adapter info without touching the harness', async () => {
    const { app } = fixture()
    const response = await app.request('/harness/v1/info')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(INFO)
  })

  it('reports the resolved provider', async () => {
    const gateway = new FakeClaudeGateway()
    gateway.providerValue = { id: 'ollama', name: 'Ollama' }
    const response = await fixture(gateway).app.request('/harness/v1/providers?directory=/tmp')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      data: [{ id: 'ollama', name: 'Ollama', activation: 'enabled' }],
    })
  })

  it('returns the live probe as health', async () => {
    const response = await fixture().app.request('/harness/v1/health')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ ok: true, version: '2.1.325' })
  })

  it('resolves a location to its canonical directory and harness project id', async () => {
    const response = await fixture().app.request('/harness/v1/locations?directory=/tmp')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      directory: '/tmp',
      harnessProject: { id: '/tmp', directory: '/tmp', canonical: '/tmp' },
    })
  })

  it('reports a missing directory as a location error', async () => {
    const response = await fixture().app.request(
      '/harness/v1/locations?directory=/definitely/missing'
    )

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({
      error: { code: 'LocationNotFoundError' },
    })
  })

  it('returns a VCS summary for a directory', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'clara-claude-vcs-'))
    const git = (...args: string[]) => execFileSync('git', args, { cwd: directory })
    git('init', '-b', 'main')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
    writeFileSync(join(directory, 'readme.md'), 'first\n')
    git('add', 'readme.md')
    git('commit', '-m', 'initial commit')

    const response = await fixture().app.request(
      `/harness/v1/vcs/summary?directory=${encodeURIComponent(directory)}`
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location: { directory },
      data: {
        provider: 'git',
        branch: { current: 'main', default: 'main' },
        base: { name: 'main', ref: expect.stringMatching(/^[0-9a-f]{40}$/), source: 'default' },
        dirty: false,
        ahead: 0,
      },
    })
  })

  it('creates and lists a thread through the harness routes', async () => {
    const { app } = fixture()
    const created = await app.request('/harness/v1/threads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'First', location: { directory: '/tmp' } }),
    })
    expect(created.status).toBe(200)
    const thread = (await created.json()) as { id: string; title: string }
    expect(thread.title).toBe('First')

    const listed = await app.request('/harness/v1/threads?project=/tmp')
    expect(await listed.json()).toMatchObject({
      data: [{ id: thread.id, title: 'First', harnessProjectID: '/tmp' }],
    })

    const read = await app.request(`/harness/v1/threads/${thread.id}`)
    expect(await read.json()).toMatchObject({ id: thread.id, title: 'First' })
  })
})
