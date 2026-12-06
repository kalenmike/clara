import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  ClaraEvent,
  ClaraThread,
  ClaraThreadMessage,
} from '@clara/api-contract'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import type { HarnessEvent } from '../src/harness/events.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HarnessConnection } from '../src/harness/types.ts'
import {
  closeHistoryDatabase,
  openHistoryDatabase,
  type HistoryDatabase,
} from '../src/history/database.ts'
import { HistoryService } from '../src/history/service.ts'
import { HistoryStore } from '../src/history/store.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import {
  closeDatabase,
  openDatabase,
  type ClaraDatabase,
} from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'

let dir: string | undefined
let main: ClaraDatabase | undefined
let history: HistoryDatabase | undefined

afterEach(() => {
  if (history) closeHistoryDatabase(history)
  if (main) closeDatabase(main)
  if (dir) rmSync(dir, { recursive: true, force: true })
  history = undefined
  main = undefined
  dir = undefined
})

function thread(id: string, patch: Partial<ClaraThread> = {}): ClaraThread {
  return {
    id,
    harnessProjectID: 'hp-1',
    title: `Thread ${id}`,
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2, idle: 2 },
    location: { directory: '/repo/demo' },
    ...patch,
  }
}

function user(id: string, created: number, text: string): ClaraThreadMessage {
  return { id, type: 'user', time: { created }, text }
}

function assistant(id: string, created: number, text: string): ClaraThreadMessage {
  return {
    id,
    type: 'assistant',
    time: { created, completed: created + 1 },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content: [{ type: 'text', text }],
    finish: 'stop',
  }
}

function event(type: string, threadID: string, extra: Record<string, unknown> = {}): ClaraEvent {
  return {
    id: `${type}:${threadID}`,
    created: Date.now(),
    type,
    data: { threadID, ...extra },
  } as unknown as ClaraEvent
}

function setup(): {
  service: HistoryService
  store: HistoryStore
  metadata: HarnessMetadataStore
  settings: SettingsStore
  emit: (type: string, threadID: string, extra?: Record<string, unknown>) => void
  setOnline: (online: boolean) => void
  addThread: (value: ClaraThread, messages: ClaraThreadMessage[]) => void
  updateMessages: (threadID: string, messages: ClaraThreadMessage[]) => void
  connection: HarnessConnection
} {
  dir = mkdtempSync(join(tmpdir(), 'clara-history-service-'))
  main = openDatabase(join(dir, 'clara.db'))
  main
    .prepare(
      `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
       VALUES ('harness-a', 'opencode', 1, 1)`
    )
    .run()
  history = openHistoryDatabase(join(dir, 'history.db'))
  const store = new HistoryStore(history)
  const settings = new SettingsStore(main)
  settings.setHistoryEnabled(true)
  const metadata = new HarnessMetadataStore(main, new SpaceStore(main))

  const connection = {
    harnessId: 'harness-a',
    kind: 'opencode',
    label: 'workstation',
    online: true,
  } as unknown as HarnessConnection
  let online = true
  const threads = new Map<string, ClaraThread>()
  const messages = new Map<string, ClaraThreadMessage[]>()
  const listeners = new Set<() => void>()
  const requestFor = async (_harnessID: string, input: { method: string; path: string }) => {
    const threadMatch = /^\/threads\/([^/]+)$/.exec(input.path)
    if (input.method === 'GET' && threadMatch) {
      const value = threads.get(decodeURIComponent(threadMatch[1]!))
      return value
        ? new Response(JSON.stringify(value), { status: 200 })
        : new Response('{}', { status: 404 })
    }
    const messageMatch = /^\/threads\/([^/]+)\/messages$/.exec(input.path)
    if (input.method === 'GET' && messageMatch) {
      const value = messages.get(decodeURIComponent(messageMatch[1]!)) ?? []
      return new Response(
        JSON.stringify({
          data: [...value].reverse(),
          cursor: { previous: null, next: null },
        }),
        { status: 200 }
      )
    }
    return new Response('{}', { status: 404 })
  }
  const harness = {
    list: () => [{ ...connection, online }],
    connection: (id: string) => (id === 'harness-a' ? { ...connection, online } : undefined),
    requestFor,
    metadata,
    overlayThread: (id: string, value: ClaraThread, scope?: { spaceID?: string; projectID?: string }) =>
      metadata.overlayThread(id, value, scope),
    publicThread: (id: string, value: ClaraThread) => {
      const harnessThreadID = value.harnessThreadID ?? value.id
      const publicID =
        (value as { publicID?: string }).publicID ??
        metadata.publicIdForThread(id, harnessThreadID) ??
        metadata.ensureThread(id, harnessThreadID)
      return { ...value, id: publicID, harnessThreadID }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  } as unknown as HarnessManager

  let listener: ((frame: HarnessEvent) => void) | undefined
  const service = new HistoryService({
    harness,
    settings,
    store,
    events: {
      subscribe: (next) => {
        listener = next
        return () => {
          listener = undefined
        }
      },
    },
    canAccess: () => true,
  })

  return {
    service,
    store,
    metadata,
    settings,
    connection,
    emit: (type, threadID, extra = {}) =>
      listener?.({ harnessID: 'harness-a', event: event(type, threadID, extra) }),
    setOnline: (value) => {
      online = value
      for (const notify of listeners) notify()
    },
    addThread: (value, valueMessages) => {
      threads.set(value.id, value)
      messages.set(value.id, valueMessages)
    },
    updateMessages: (threadID, value) => {
      messages.set(threadID, value)
    },
  }
}

describe('history service', () => {
  it('captures a settle incrementally and marks a live step', async () => {
    const context = setup()
    context.addThread(thread('ses_1'), [user('m1', 1, 'hello'), assistant('m2', 2, 'hi')])
    context.service.start()

    context.emit('thread.idle', 'ses_1')
    await context.service.flush()

    const publicID = context.metadata.publicIdForThread('harness-a', 'ses_1')!
    expect(context.store.thread(publicID)).toMatchObject({
      status: 'complete',
      messageCount: 2,
      harnessThreadID: 'ses_1',
    })

    context.updateMessages('ses_1', [
      user('m1', 1, 'hello'),
      assistant('m2', 2, 'hi'),
      user('m3', 3, 'again'),
    ])
    context.emit('thread.step.ended', 'ses_1', { assistantMessageID: 'm4' })
    await context.service.flush()

    expect(context.store.thread(publicID)).toMatchObject({
      status: 'live',
      messageCount: 3,
    })
    expect(context.store.allMessages(publicID).map((item) => item.message.id)).toEqual([
      'm1',
      'm2',
      'm3',
    ])

    context.emit('thread.idle', 'ses_1')
    await context.service.flush()
    expect(context.store.thread(publicID)?.status).toBe('complete')
  })

  it('records sub-agent parent and root IDs and skips automation threads', async () => {
    const context = setup()
    context.addThread(thread('ses_parent'), [user('p1', 1, 'root')])
    context.addThread(thread('ses_child', { parentID: 'ses_parent' }), [
      user('c1', 2, 'child'),
    ])
    context.addThread(thread('ses_hidden', { metadata: { automation: true } }), [
      user('h1', 3, 'hidden'),
    ])
    context.service.start()

    context.emit('thread.idle', 'ses_parent')
    context.emit('thread.idle', 'ses_child')
    context.emit('thread.idle', 'ses_hidden')
    await context.service.flush()

    const parentID = context.metadata.publicIdForThread('harness-a', 'ses_parent')!
    const childID = context.metadata.publicIdForThread('harness-a', 'ses_child')!
    expect(context.store.thread(parentID)).toBeDefined()
    expect(context.store.thread(childID)).toMatchObject({
      parentID,
      rootID: parentID,
    })
    expect(context.store.threadByHarness('harness-a', 'ses_hidden')).toBeUndefined()
  })

  it('stops capture when disabled, deletes on thread deletion, and marks partial on stop', async () => {
    const context = setup()
    context.addThread(thread('ses_1'), [user('m1', 1, 'hello')])
    context.service.start()

    context.emit('thread.step.ended', 'ses_1', { assistantMessageID: 'm2' })
    await context.service.flush()
    const publicID = context.metadata.publicIdForThread('harness-a', 'ses_1')!
    expect(context.store.thread(publicID)?.status).toBe('live')

    await context.service.stop()
    expect(context.store.thread(publicID)?.status).toBe('partial')

    context.settings.setHistoryEnabled(false)
    context.service.start()
    context.addThread(thread('ses_2'), [user('n1', 1, 'ignored')])
    context.emit('thread.idle', 'ses_2')
    await context.service.flush()
    expect(context.store.threadByHarness('harness-a', 'ses_2')).toBeUndefined()

    context.settings.setHistoryEnabled(true)
    context.emit('thread.deleted', 'ses_1')
    await context.service.flush()
    expect(context.store.thread(publicID)).toBeUndefined()
  })
})
