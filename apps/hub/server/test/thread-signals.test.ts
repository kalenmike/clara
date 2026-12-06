import { describe, expect, it } from 'vitest'
import type { ClaraForm, ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { ThreadSignalsService } from '../src/activity/thread-signals.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HarnessRequest } from '../src/harness/types.ts'
import { loadThreadAttention } from '../src/push/attention.ts'
import { createThreadIdentities } from './support/thread-identities.ts'

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

type HarnessOptions = {
  owners?: Record<string, string>
  online?: string[]
  forms?: Record<string, ClaraForm[]>
  fail?: Set<string>
}

type SignalBody = {
  data: Array<{
    threadID: string
    signals: {
      last: 'user' | 'assistant' | 'none'
      awaitingInput: boolean
      lastError: boolean
      planReply: boolean
    }
  }>
}

function userMessage(created = 2): ClaraThreadMessage {
  return {
    id: `user-${created}`,
    type: 'user',
    time: { created },
    text: 'hello',
  }
}

function assistantMessage(options: { created?: number; finish?: string } = {}): ClaraThreadMessage {
  return {
    id: 'assistant-1',
    type: 'assistant',
    time: { created: options.created ?? 2 },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content: [],
    finish: (options.finish ?? 'stop') as 'stop',
  }
}

function form(threadID: string): ClaraForm {
  return {
    id: `form-${threadID}`,
    threadID,
    title: 'Pick one',
    fields: [{ key: 'answer', type: 'string', title: 'Answer' }],
  }
}

function thread(id: string): ClaraThread {
  return {
    id,
    harnessProjectID: 'p1',
    agent: 'build',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    title: `Thread ${id}`,
    location: { directory: '/workspace' },
  }
}

function fakeHarness(options: HarnessOptions = {}) {
  const calls: string[] = []
  const owners = options.owners ?? { s1: 'harness-a', s2: 'harness-a' }
  const online = new Set(options.online ?? ['harness-a'])
  const forms = options.forms ?? {}
  const fail = options.fail ?? new Set<string>()
  const identities = createThreadIdentities()

  const harness = {
    configured: true,
    generation: 1,
    list: () => [...online].map((harnessId) => ({ harnessId, online: true })),
    connection: (harnessID: string) =>
      online.has(harnessID) ? { harnessId: harnessID } : undefined,
    metadata: {
      harnessIdForThread: (threadID: string) => owners[threadID],
      ensureThread: identities.ensureThread,
      publicIdForThread: identities.publicIdForThread,
      threadForPublicId: identities.threadForPublicId,
    },
    requestFor: async (harnessID: string, input: { path: string; search?: string }) => {
      calls.push(`${harnessID}:${input.path}`)
      const search = new URLSearchParams(
        input.search?.startsWith('?') ? input.search.slice(1) : input.search
      )
      const single = /^\/threads\/([^/]+)$/.exec(input.path)
      if (single) return json(thread(single[1]!))
      const match = /^\/threads\/([^/]+)\/(messages|forms)$/.exec(input.path)
      if (!match) return json({ error: { code: 'not_found', message: 'not found' } }, 404)
      const [, threadID, endpoint] = match
      if (endpoint === 'forms') {
        // Adapters return the pending forms as a bare array, not an envelope.
        return json(forms[threadID!] ?? [])
      }
      if (fail.has(threadID!)) {
        return json({ error: { code: 'upstream_error', message: 'boom' } }, 500)
      }
      const type = search.get('type')
      if (type === 'user') return json({ data: [userMessage()] })
      if (type === 'assistant') return json({ data: [assistantMessage()] })
      return json({ data: [] })
    },
  } as unknown as HarnessManager

  return { harness, calls, publicID: identities.publicID }
}

function harnessClient(harness: HarnessManager, harnessID: string): HarnessRequest {
  return {
    request: (input, signal) => harness.requestFor(harnessID, input, signal),
  }
}

function testDependencies(harness: HarnessManager): ApiDependencies {
  return {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => undefined,
  }
}

function createTestApi(harness: HarnessManager) {
  return createApiApp(testDependencies(harness), { token: 'secret' })
}

function request(path: string): Request {
  return new Request(`http://clara.local${path}`, {
    headers: { authorization: 'Bearer secret' },
  })
}

describe('thread signals', () => {
  it('answers many threads in one request and omits unknown or offline owners', async () => {
    const fake = fakeHarness({
      owners: { s1: 'harness-a', s2: 'harness-a', offline: 'harness-b' },
      online: ['harness-a'],
      forms: { s1: [form('s1')] },
    })
    const api = createTestApi(fake.harness)
    const s1 = fake.publicID('harness-a', 's1')
    const s2 = fake.publicID('harness-a', 's2')
    const offline = fake.publicID('harness-b', 'offline')

    const response = await api.fetch(
      request(`/v1/threads/signals?threads=${s1}@10,${s2}@20,unknown@30,${offline}@40`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as SignalBody

    expect(body.data.map((entry) => entry.threadID)).toEqual([s1, s2])
    expect(body.data[0]?.signals).toEqual({
      last: 'assistant',
      awaitingInput: true,
      lastError: false,
      planReply: true,
    })
    expect(body.data[1]?.signals).toEqual({
      last: 'assistant',
      awaitingInput: false,
      lastError: false,
      planReply: true,
    })
    // Three harness reads per resolved thread, never one per unknown thread.
    expect(fake.calls.filter((call) => call.startsWith('harness-a:'))).toHaveLength(6)
  })

  it('reuses cached signals until the thread updated stamp changes', async () => {
    const fake = fakeHarness()
    const signals = new ThreadSignalsService(testDependencies(fake.harness))

    await signals.forThread('harness-a', 's1', 10)
    expect(fake.calls).toHaveLength(3)

    await signals.forThread('harness-a', 's1', 10)
    expect(fake.calls).toHaveLength(3)

    await signals.forThread('harness-a', 's1', 11)
    expect(fake.calls).toHaveLength(6)
  })

  it('coalesces concurrent reads for the same thread', async () => {
    const fake = fakeHarness({ owners: { s1: 'harness-a' } })
    const api = createTestApi(fake.harness)
    const s1 = fake.publicID('harness-a', 's1')

    const [first, second] = await Promise.all([
      api.fetch(request(`/v1/threads/signals?threads=${s1}@10`)),
      api.fetch(request(`/v1/threads/signals?threads=${s1}@10`)),
    ])

    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(fake.calls).toHaveLength(3)
  })

  it('keeps the rest of a batch when one thread fails', async () => {
    const fake = fakeHarness({ fail: new Set(['s2']) })
    const api = createTestApi(fake.harness)
    const s1 = fake.publicID('harness-a', 's1')
    const s2 = fake.publicID('harness-a', 's2')

    const response = await api.fetch(request(`/v1/threads/signals?threads=${s1}@10,${s2}@20`))
    expect(response.status).toBe(200)
    const body = (await response.json()) as SignalBody
    expect(body.data.map((entry) => entry.threadID)).toEqual([s1])
  })

  it('rejects a malformed or oversized batch', async () => {
    const fake = fakeHarness()
    const api = createTestApi(fake.harness)

    const malformed = await api.fetch(request('/v1/threads/signals?threads=s1'))
    expect(malformed.status).toBe(400)

    const ids = Array.from({ length: 101 }, (_, index) => `s${index}@1`).join(',')
    const oversized = await api.fetch(request(`/v1/threads/signals?threads=${ids}`))
    expect(oversized.status).toBe(400)
  })
})

describe('thread attention', () => {
  it('reads a bare thread body and reports a pending question', async () => {
    const fake = fakeHarness({ owners: { s1: 'harness-a' }, forms: { s1: [form('s1')] } })

    const attention = await loadThreadAttention(harnessClient(fake.harness, 'harness-a'), 's1')

    expect(attention?.kind).toBe('question')
    expect(attention?.thread.id).toBe('s1')
  })

  it('returns no attention when the harness has no thread', async () => {
    const client: HarnessRequest = {
      request: async () => json({ error: { code: 'not_found', message: 'not found' } }, 404),
    }

    expect(await loadThreadAttention(client, 'missing')).toBeNull()
  })
})
