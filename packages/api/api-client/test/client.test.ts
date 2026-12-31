import { describe, expect, it } from 'vitest'
import { createClaraClient, ClaraApiError } from '../src/index.ts'

type Recorded = {
  method: string
  url: string
  headers: Headers
  body?: string
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fakeFetch(handler: (request: Request) => Response | Promise<Response>): {
  fetch: typeof globalThis.fetch
  requests: Recorded[]
} {
  const requests: Recorded[] = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    requests.push({
      method: request.method,
      url: request.url,
      headers: request.headers,
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    })
    return handler(request)
  }
  return { fetch: fetch as typeof globalThis.fetch, requests }
}

describe('Clara API client', () => {
  it('lists spaces with query parameters', async () => {
    const fake = fakeFetch(() => json([{ id: 's1' }]))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.space.list({ archived: true })).resolves.toEqual([{ id: 's1' }])
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/spaces?archived=true')
  })

  it('moves a project to another space', async () => {
    const fake = fakeFetch(() => json({ projectID: 'p1', merged: false, cases: 2 }))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.space.project.move({ spaceID: 's1', projectID: 'p1', targetSpaceID: 's2' })

    expect(fake.requests[0]?.method).toBe('POST')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/spaces/s1/projects/p1/move')
    expect(JSON.parse(fake.requests[0]?.body ?? '')).toEqual({ spaceID: 's2' })
  })

  it('removes a project with an explicit delete mode', async () => {
    const fake = fakeFetch(() =>
      json({ removed: true, harnesses: [], history: { cleared: 1, failed: 0 } })
    )
    const client = createClaraClient({ fetch: fake.fetch })

    await client.space.project.remove({ spaceID: 's1', projectID: 'p1', mode: 'propagate' })
    expect(fake.requests[0]?.method).toBe('DELETE')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/spaces/s1/projects/p1?mode=propagate')
  })

  it('reads attention and working activity across paired harnesses', async () => {
    const fake = fakeFetch(() => json({ data: [], harnesses: [] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.activity.threads()).resolves.toEqual({ data: [], harnesses: [] })
    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/activity/threads')

    await client.activity.threads({ space: 's1' })
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/activity/threads?space=s1')

    await client.activity.threads({ space: 's1', refresh: true })
    expect(fake.requests[2]?.url).toBe('http://clara.api/v1/activity/threads?space=s1&refresh=true')
  })

  it('batches thread signals into one read', async () => {
    const fake = fakeFetch(() => json({ data: [] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.thread.signals({
        threads: [
          { threadID: 's/1', updated: 10 },
          { threadID: 's2', updated: 20 },
        ],
      })
    ).resolves.toEqual({ data: [] })

    expect(fake.requests[0]?.method).toBe('GET')
    const url = new URL(fake.requests[0]!.url)
    expect(url.pathname).toBe('/v1/threads/signals')
    expect(url.searchParams.get('threads')).toBe('s/1@10,s2@20')
  })

  it('reads and stops closing work', async () => {
    const fake = fakeFetch(() => json({ threads: [], background: [] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.thread.closing()).resolves.toEqual({ threads: [], background: [] })
    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/threads/closing')

    await client.thread.stopClosing({
      threads: ['t1'],
      background: [{ threadID: 't2', workID: 'w1' }],
    })
    expect(fake.requests[1]?.method).toBe('POST')
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/threads/closing/stop')
    expect(JSON.parse(fake.requests[1]?.body ?? '{}')).toEqual({
      threads: ['t1'],
      background: [{ threadID: 't2', workID: 'w1' }],
    })
  })

  it('archives many threads in one request', async () => {
    const fake = fakeFetch(() => json({ jobID: 'job-1', failed: ['t2'] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.thread.archiveMany({ jobID: 'job-1', threadIDs: ['t1', 't2'] })
    ).resolves.toEqual({ jobID: 'job-1', failed: ['t2'] })

    expect(fake.requests).toHaveLength(1)
    expect(fake.requests[0]?.method).toBe('POST')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/threads/archive')
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({
      jobID: 'job-1',
      threadIDs: ['t1', 't2'],
    })
  })

  it('lists captured history threads and requests superseded messages explicitly', async () => {
    const fake = fakeFetch((request) =>
      request.url.includes('/v1/history/threads')
        ? json({ data: [] })
        : json({ data: [], cursor: { previous: null, next: null } })
    )
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.history.threads({ status: 'ready', space: 's1', project: 'p1', harnessID: 'h1' })
    ).resolves.toEqual({ data: [] })
    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe(
      'http://clara.api/v1/history/threads?status=ready&space=s1&project=p1&harnessID=h1'
    )

    await client.message.list({ threadID: 't1', view: 'all', includeSuperseded: true })
    expect(fake.requests[1]?.url).toBe(
      'http://clara.api/v1/threads/t1/messages?view=all&includeSuperseded=true'
    )
  })

  it('triggers a hub history capture for one thread', async () => {
    const fake = fakeFetch(() => new Response(null, { status: 204 }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.history.capture({ threadID: 's/1' })).resolves.toBeUndefined()
    expect(fake.requests[0]?.method).toBe('POST')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/history/threads/s%2F1/capture')
  })

  it('sends a prompt to the thread endpoint', async () => {
    const fake = fakeFetch(() => json({ id: 'inbox-1' }))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.thread.prompt({ threadID: 's/1', text: 'hello', delivery: 'steer' })

    expect(fake.requests[0]?.method).toBe('POST')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/threads/s%2F1/prompt')
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({
      text: 'hello',
      delivery: 'steer',
    })
  })

  it('cancels a form with a DELETE body', async () => {
    const fake = fakeFetch(() => new Response(null, { status: 204 }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.thread.form.cancel({ threadID: 's1', formID: 'f1', message: 'no' })
    ).resolves.toBeUndefined()

    expect(fake.requests[0]?.method).toBe('DELETE')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/threads/s1/forms/f1')
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({ message: 'no' })
  })

  it('reads a VCS summary for a location', async () => {
    const summary = {
      location: { directory: '/repo' },
      data: {
        provider: 'git',
        branch: { current: 'feature', default: 'main' },
        base: { name: 'main', ref: 'a'.repeat(40), source: 'default' },
        dirty: true,
        ahead: 2,
        behind: 1,
      },
    }
    const fake = fakeFetch(() => json(summary))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.vcs.summary({ location: { directory: '/repo' }, harnessID: 'h1' })
    ).resolves.toEqual(summary)
    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe(
      'http://clara.api/v1/vcs/summary?directory=%2Frepo&harnessID=h1'
    )

    await client.vcs.summary()
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/vcs/summary')
  })

  it('reads plan usage for a harness location', async () => {
    const fake = fakeFetch(() => json({ data: null }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.usage.get({ location: { directory: '/repo' }, harnessID: 'h1' })
    ).resolves.toEqual({ data: null })
    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/usage?directory=%2Frepo&harnessID=h1')
  })

  it('maps VCS diff and Git log to read-only GET requests', async () => {
    const fake = fakeFetch(() => json({ data: [] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.vcs.diff({
      location: { directory: '/repo' },
      harnessID: 'h1',
      mode: 'working',
      context: 0,
    })
    await client.git.log({ directory: '/repo', harnessID: 'h1', base: 'abc1234' })

    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe(
      'http://clara.api/v1/vcs/diff?directory=%2Frepo&harnessID=h1&mode=working&context=0'
    )
    expect(fake.requests[1]?.url).toBe(
      'http://clara.api/v1/git/log?directory=%2Frepo&harnessID=h1&base=abc1234'
    )
  })

  it('scopes thread creation, lists, and catalogs to a harness', async () => {
    const fake = fakeFetch((request) =>
      request.url.includes('/v1/threads') ? json({ id: 's1' }) : json({ data: [] })
    )
    const client = createClaraClient({ fetch: fake.fetch })

    await client.thread.create({
      harnessID: 'h1',
      location: { directory: '/repo' },
    })
    await client.thread.list({ project: 'p1', harnessID: 'h1' })
    await client.agent.list({ harnessID: 'h1' })
    await client.model.list({ harnessID: 'h1' })

    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({
      harnessID: 'h1',
      location: { directory: '/repo' },
    })
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/threads?project=p1&harnessID=h1')
    expect(fake.requests[2]?.url).toBe('http://clara.api/v1/agents?harnessID=h1')
    expect(fake.requests[3]?.url).toBe('http://clara.api/v1/models?harnessID=h1')
  })

  it('passes a space hint through thread creation', async () => {
    const fake = fakeFetch(() => json({ id: 't1' }))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.thread.create({
      spaceID: 's1',
      location: { directory: '/repo' },
    })

    expect(fake.requests[0]?.method).toBe('POST')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/threads')
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({
      spaceID: 's1',
      location: { directory: '/repo' },
    })
  })

  it('returns undefined for a no-content response', async () => {
    const fake = fakeFetch(() => new Response(null, { status: 204 }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.thread.remove({ threadID: 's1' })).resolves.toBeUndefined()
  })

  it('throws a typed error for API failures', async () => {
    const fake = fakeFetch(() => json({ error: { code: 'not_found', message: 'missing' } }, 404))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.thread.get({ threadID: 's1' })).rejects.toMatchObject({
      name: 'ClaraApiError',
      status: 404,
      code: 'not_found',
      message: 'missing',
    })
    await expect(client.thread.get({ threadID: 's1' })).rejects.toBeInstanceOf(ClaraApiError)
  })

  it('reads the Lab service status and sends start and restart controls', async () => {
    const status = {
      state: 'running',
      controllable: true,
      health: { ok: true, service: 'clara-lab', connected: true, tokenPresent: true },
    }
    const fake = fakeFetch(() => json(status))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.lab.service()).resolves.toEqual(status)
    await expect(client.lab.startService()).resolves.toEqual(status)
    await expect(client.lab.restartService()).resolves.toEqual(status)

    expect(fake.requests.map((item) => [item.method, item.url])).toEqual([
      ['GET', 'http://clara.api/v1/lab/service'],
      ['POST', 'http://clara.api/v1/lab/service/start'],
      ['POST', 'http://clara.api/v1/lab/service/restart'],
    ])
  })

  it('reads hub status from the info endpoint', async () => {
    const fake = fakeFetch(() => json({ api: { version: 'v1' } }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.server.status()).resolves.toEqual({ api: { version: 'v1' } })
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/info')
  })

  it('retracts, restores, and discards a message rollback', async () => {
    const fake = fakeFetch((request) => {
      if (request.url.endsWith('/retract') && request.method === 'POST') {
        return json({ kind: 'reverted', revert: { messageID: 'm1' } })
      }
      return new Response(null, { status: 204 })
    })
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.thread.retract({ threadID: 's1', messageID: 'm1', files: false })
    ).resolves.toEqual({ kind: 'reverted', revert: { messageID: 'm1' } })
    expect(fake.requests[0]?.method).toBe('POST')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/threads/s1/retract')
    expect(fake.requests[0]?.body).toBe('{"messageID":"m1","files":false}')

    await client.thread.unretract({ threadID: 's1' })
    await client.thread.commitRetract({ threadID: 's1' })
    expect(fake.requests[1]?.method).toBe('DELETE')
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/threads/s1/retract')
    expect(fake.requests[2]?.method).toBe('POST')
    expect(fake.requests[2]?.url).toBe('http://clara.api/v1/threads/s1/retract/commit')
  })

  it('reads the theme catalog and one nested theme file', async () => {
    const fake = fakeFetch((request) =>
      request.url.endsWith('/v1/themes')
        ? json({ provider: 'clara', checkedAt: 'now', sources: [], themes: [] })
        : json({ schemaVersion: 1, name: 'Aurora' })
    )
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.theme.catalog()).resolves.toMatchObject({ provider: 'clara' })
    await expect(
      client.theme.file({
        registryId: 'official',
        provider: 'clara',
        product: 'aurora',
        version: '1.0.0',
        file: '1.0.0/themes/aurora.json',
      })
    ).resolves.toMatchObject({ name: 'Aurora' })

    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/themes')
    expect(fake.requests[1]?.url).toBe(
      'http://clara.api/v1/themes/official/clara/aurora/1.0.0/1.0.0/themes/aurora.json'
    )
  })

  it('lists and creates host directories through the directory endpoints', async () => {
    const list = {
      path: '/home',
      parent: '/',
      home: '/home/user',
      data: [{ name: 'docs', path: '/home/docs' }],
    }
    const created = { name: 'projects', path: '/home/projects' }
    const fake = fakeFetch((request) => (request.method === 'POST' ? json(created) : json(list)))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.directory.list({ harnessID: 'h1', path: '/home' })).resolves.toEqual(list)
    await expect(
      client.directory.create({ harnessID: 'h1', parent: '/home', path: '/home/projects' })
    ).resolves.toEqual(created)

    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/directories?harnessID=h1&path=%2Fhome')
    expect(fake.requests[1]?.method).toBe('POST')
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/directories')
    expect(JSON.parse(fake.requests[1]?.body ?? '{}')).toEqual({
      harnessID: 'h1',
      parent: '/home',
      path: '/home/projects',
    })
  })

  it('passes an abort signal to the transport', async () => {
    const controller = new AbortController()
    let seen: AbortSignal | undefined
    const fake = fakeFetch((request) => {
      seen = request.signal
      return json({ id: 'p1' })
    })
    const client = createClaraClient({ fetch: fake.fetch })

    await client.thread.get({ threadID: 's1' }, { signal: controller.signal })
    controller.abort()
    expect(seen?.aborted).toBe(true)
  })
})

describe('Clara Cases API client', () => {
  const detail = {
    case: { id: 'c1' },
    threads: [],
    logs: [],
  }

  it('lists cases with space, view, and limit filters', async () => {
    const fake = fakeFetch(() => json({ data: [] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.cases.list({ space: 's1', view: 'closed', limit: 10 })).resolves.toEqual({
      data: [],
    })
    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/cases?space=s1&view=closed&limit=10')
  })

  it('lists and reads thread artifacts', async () => {
    const fake = fakeFetch(() => json({ data: [] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.thread.artifacts.list({ threadID: 't/1' })
    await client.thread.artifacts.read({ threadID: 't/1', artifactID: 'a1', raw: true })

    expect(fake.requests.map((request) => request.url)).toEqual([
      'http://clara.api/v1/threads/t%2F1/artifacts',
      'http://clara.api/v1/threads/t%2F1/artifacts/a1?raw=true',
    ])
  })

  it('reads, updates, closes, and reopens one case', async () => {
    const fake = fakeFetch(() => json(detail))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.cases.get({ caseID: 'c/1' })
    await client.cases.update({ caseID: 'c/1', name: 'Renamed', description: 'Updated' })
    await client.cases.close({ caseID: 'c/1' })
    await client.cases.reopen({ caseID: 'c/1' })

    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET http://clara.api/v1/cases/c%2F1',
      'PATCH http://clara.api/v1/cases/c%2F1',
      'POST http://clara.api/v1/cases/c%2F1/close',
      'POST http://clara.api/v1/cases/c%2F1/reopen',
    ])
    expect(JSON.parse(fake.requests[1]?.body ?? '{}')).toEqual({
      name: 'Renamed',
      description: 'Updated',
    })
  })

  it('reads, adds, and removes message stars', async () => {
    const fake = fakeFetch(() => json({ threadID: 't/1', messageIDs: [] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.thread.stars.get({ threadID: 't/1' })
    await client.thread.stars.add({ threadID: 't/1', messageID: 'question:a/b' })
    await client.thread.stars.remove({ threadID: 't/1', messageID: 'question:a/b' })

    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET http://clara.api/v1/threads/t%2F1/stars',
      'PUT http://clara.api/v1/threads/t%2F1/stars/question%3Aa%2Fb',
      'DELETE http://clara.api/v1/threads/t%2F1/stars/question%3Aa%2Fb',
    ])
  })

  it('creates a Case with a name, description, and initial threads', async () => {
    const fake = fakeFetch(() => json(detail, 201))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.cases.create({
        spaceID: 's1',
        name: 'Draft the migration',
        description: 'Watch the legacy table',
        threads: [{ harnessID: 'h1', threadID: 't1' }],
      })
    ).resolves.toMatchObject({ case: { id: 'c1' } })

    expect(fake.requests[0]?.method).toBe('POST')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/cases')
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({
      spaceID: 's1',
      name: 'Draft the migration',
      description: 'Watch the legacy table',
      threads: [{ harnessID: 'h1', threadID: 't1' }],
    })
  })

  it('adds and removes linked threads by harness and thread ID', async () => {
    const fake = fakeFetch(() => json(detail))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.cases.addThreads({
      caseID: 'c/1',
      threads: [{ harnessID: 'h/1', threadID: 't/1' }],
    })
    await client.cases.removeThread({ caseID: 'c/1', harnessID: 'h/1', threadID: 't/1' })

    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'POST http://clara.api/v1/cases/c%2F1/threads',
      'DELETE http://clara.api/v1/cases/c%2F1/threads/h%2F1/t%2F1',
    ])
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({
      threads: [{ harnessID: 'h/1', threadID: 't/1' }],
    })
  })

  it('creates, edits, and deletes log entries', async () => {
    const fake = fakeFetch(() => json(detail))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.cases.addLog({ caseID: 'c/1', category: 'Update', body: 'Progress' })
    await client.cases.updateLog({ caseID: 'c/1', logID: 'l/1', body: 'Edited' })
    await client.cases.removeLog({ caseID: 'c/1', logID: 'l/1' })

    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'POST http://clara.api/v1/cases/c%2F1/logs',
      'PATCH http://clara.api/v1/cases/c%2F1/logs/l%2F1',
      'DELETE http://clara.api/v1/cases/c%2F1/logs/l%2F1',
    ])
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({
      category: 'Update',
      body: 'Progress',
    })
    expect(JSON.parse(fake.requests[1]?.body ?? '{}')).toEqual({ body: 'Edited' })
  })

  it('deletes a case', async () => {
    const fake = fakeFetch(() => new Response(null, { status: 204 }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.cases.remove({ caseID: 'c1' })).resolves.toBeUndefined()
    expect(fake.requests[0]?.method).toBe('DELETE')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/cases/c1')
  })
})
