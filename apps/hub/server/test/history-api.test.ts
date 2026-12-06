import { describe, expect, it } from 'vitest'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HistoryService } from '../src/history/service.ts'
import type { HistoryThreadRecord } from '../src/history/store.ts'

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://clara.local${path}`, {
    ...init,
    headers: { authorization: 'Bearer secret', ...init.headers },
  })
}

function record(patch: Partial<HistoryThreadRecord> = {}): HistoryThreadRecord {
  return {
    id: 'public-thread-1',
    harnessID: 'harness-a',
    harnessThreadID: 'ses_1',
    harnessKind: 'opencode',
    harnessLabel: 'workstation',
    spaceID: 'space-1',
    projectID: 'project-1',
    harnessProjectID: 'hp-1',
    title: 'Retained thread',
    status: 'complete',
    capturedAt: 100,
    messageCount: 2,
    truncated: false,
    location: { directory: '/repo/demo' },
    ...patch,
  } as HistoryThreadRecord
}

const messages: ClaraThreadMessage[] = [
  { id: 'm1', type: 'user', time: { created: 1 }, text: 'hello' },
  { id: 'm2', type: 'system', time: { created: 2 }, text: 'world' },
]

function api(history: Partial<HistoryService>): {
  fetch: (request: Request) => Promise<Response>
} {
  const deps: ApiDependencies = {
    harness: {} as HarnessManager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    history: () => history as HistoryService,
    log: () => undefined,
  }
  return createApiApp(deps, { token: 'secret' })
}

describe('retained history API', () => {
  it('lists and reads a retained thread with its provenance', async () => {
    const app = api({
      list: () => [record()],
      thread: () => record(),
    })

    const listed = await app.fetch(request('/v1/history/threads?space=space-1'))
    expect(listed.status).toBe(200)
    const body = (await listed.json()) as {
      data: ClaraThread[]
      cursor: { previous: null; next: null }
    }
    expect(body.data[0]).toMatchObject({
      id: 'public-thread-1',
      harnessThreadID: 'ses_1',
      history: { status: 'complete', capturedAt: 100, messageCount: 2 },
    })

    const detail = await app.fetch(request('/v1/history/threads/public-thread-1'))
    expect(detail.status).toBe(200)
    expect((await detail.json()) as ClaraThread).toMatchObject({
      id: 'public-thread-1',
      title: 'Retained thread',
    })
  })

  it('serves retained messages with a history source', async () => {
    const app = api({
      thread: () => record(),
      messages: () => ({
        data: messages,
        cursor: { previous: null, next: null },
      }),
    })

    const response = await app.fetch(
      request('/v1/history/threads/public-thread-1/messages?order=asc&limit=100')
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThreadMessage[]
      source: string
      capturedAt: number
    }
    expect(body.data.map((message) => message.id)).toEqual(['m1', 'm2'])
    expect(body.source).toBe('history')
    expect(body.capturedAt).toBe(100)
  })

  it('reads an exported transcript after its message rows were cleared', async () => {
    const app = api({
      thread: () => record({ messageCount: 0, lastExportID: 'export-1', exportedAt: 200 }),
      exportThreadMessages: async () => messages,
    })

    const response = await app.fetch(
      request('/v1/history/threads/public-thread-1/messages')
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: ClaraThreadMessage[]
      source: string
      exportID: string
    }
    expect(body.data.map((message) => message.id)).toEqual(['m1', 'm2'])
    expect(body.source).toBe('export')
    expect(body.exportID).toBe('export-1')
  })

  it('starts an export and lists its record', async () => {
    const exportRecord = {
      id: 'export-1',
      createdAt: 1,
      status: 'writing' as const,
      scope: {},
      threadCount: 0,
      messageCount: 0,
    }
    const app = api({
      exportAvailable: () => true,
      startExport: () => exportRecord,
      listExports: () => [exportRecord],
      exportRecord: () => exportRecord,
    })

    const started = await app.fetch(
      request('/v1/history/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clear: true }),
      })
    )
    expect(started.status).toBe(202)
    expect(await started.json()).toEqual({ export: exportRecord })

    const listed = await app.fetch(request('/v1/history/exports'))
    expect(listed.status).toBe(200)
    expect(await listed.json()).toEqual({ data: [exportRecord] })
  })

  it('deletes a retained thread and reports an unknown one', async () => {
    let deleted: string | undefined
    const app = api({
      thread: (id) => (id === 'public-thread-1' ? undefined : undefined),
      deleteThread: (id) => {
        deleted = id
      },
    })

    const removed = await app.fetch(
      request('/v1/history/threads/public-thread-1', { method: 'DELETE' })
    )
    expect(removed.status).toBe(204)
    expect(deleted).toBe('public-thread-1')

    const missing = await app.fetch(request('/v1/history/threads/public-thread-1'))
    expect(missing.status).toBe(404)
  })
})
