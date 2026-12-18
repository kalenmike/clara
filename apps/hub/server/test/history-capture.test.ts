import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraEvent, ClaraThreadMessage } from '@clara/api-contract'
import type { HarnessEvent } from '../src/harness/events.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HarnessConnection } from '../src/harness/types.ts'
import {
  cleanupDeletedTranscriptLogs,
  deleteTranscriptLog,
  TranscriptLogReader,
} from '../src/history/log/index.ts'
import {
  HistoryService,
  type HistoryEventSource,
  type HistoryReadResult,
} from '../src/history/service.ts'
import { HistoryMetadataStore } from '../src/history/store.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase } from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'

const HARNESS = 'harness-a'

const cleanups: Array<() => Promise<void> | void> = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup()
  }
})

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
    id: `${type}:${threadID}:${Math.random()}`,
    created: Date.now(),
    type,
    data: { threadID, ...extra },
  } as unknown as ClaraEvent
}

class FakeEvents implements HistoryEventSource {
  private readonly listeners = new Set<(frame: HarnessEvent) => void>()

  subscribe(listener: (frame: HarnessEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  emit(harnessID: string, value: ClaraEvent): void {
    for (const listener of this.listeners) listener({ harnessID, event: value })
  }
}

class FakeHarness {
  online = true
  fail = false
  truncated = false
  delayMs = 0
  requests: Array<{ harnessID: string; path: string; search?: string }> = []
  active = 0
  maxActive = 0
  private readonly threads = new Map<string, ClaraThreadMessage[]>()
  private readonly missing = new Set<string>()
  private readonly listeners = new Set<() => void>()
  readonly metadata: HarnessMetadataStore
  readonly manager: HarnessManager

  constructor(metadata: HarnessMetadataStore) {
    this.metadata = metadata
    this.manager = this as unknown as HarnessManager
  }

  list(): HarnessConnection[] {
    return [this.connection(HARNESS) as HarnessConnection]
  }

  connection(harnessID: string): HarnessConnection | undefined {
    if (harnessID !== HARNESS) return undefined
    return {
      id: `connection-${HARNESS}`,
      harnessId: HARNESS,
      adapterId: 'adapter-a',
      kind: 'opencode',
      label: 'Fake',
      transport: 'local',
      online: this.online,
      capabilities: {},
      createdAt: 1,
      updatedAt: 1,
    } as HarnessConnection
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  setOnline(online: boolean): void {
    this.online = online
    for (const listener of this.listeners) listener()
  }

  setMessages(threadID: string, messages: ClaraThreadMessage[]): void {
    this.missing.delete(threadID)
    this.threads.set(
      threadID,
      messages.map((message) => structuredClone(message))
    )
  }

  removeThread(threadID: string): void {
    this.missing.add(threadID)
    this.threads.delete(threadID)
  }

  async requestFor(
    harnessID: string,
    input: { method: string; path: string; search?: string }
  ): Promise<Response> {
    this.requests.push({
      harnessID,
      path: input.path,
      ...(input.search ? { search: input.search } : {}),
    })
    if (this.delayMs > 0) {
      this.active += 1
      this.maxActive = Math.max(this.maxActive, this.active)
      await new Promise((resolve) => setTimeout(resolve, this.delayMs))
      this.active -= 1
    }
    if (this.fail) return new Response('{"error":{"message":"fake failure"}}', { status: 502 })
    const match = /^\/threads\/([^/]+)\/messages$/.exec(input.path)
    if (!match || input.method !== 'GET') return new Response('{}', { status: 404 })
    const threadID = decodeURIComponent(match[1]!)
    if (this.missing.has(threadID)) return new Response('{}', { status: 404 })
    const messages = this.threads.get(threadID) ?? []
    if (this.truncated) {
      const latest = messages.length > 0 ? [messages[messages.length - 1]!] : []
      return Response.json({ data: latest, cursor: { previous: null, next: 'more' } })
    }
    const search = new URLSearchParams(input.search ?? '')
    const rawLimit = Number(search.get('limit') ?? '100')
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? rawLimit : 100
    const cursor = search.get('cursor') ?? undefined
    const offset = cursor?.startsWith('offset:') ? Number(cursor.slice('offset:'.length)) : 0
    const ordered = search.get('order') === 'asc' ? [...messages] : [...messages].reverse()
    const page = ordered.slice(offset, offset + limit)
    const nextOffset = offset + limit
    const next = nextOffset < ordered.length ? `offset:${nextOffset}` : null
    return Response.json({
      data: page,
      cursor: { previous: null, next },
    })
  }
}

function createContext(options: { history?: boolean; maxSnapshotPages?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clara-history-capture-'))
  const db = openDatabase(join(dir, 'clara.db'))
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', 1, 1) ON CONFLICT(harness_id) DO NOTHING`
  ).run(HARNESS)
  const settings = new SettingsStore(db)
  if (options.history) settings.setHistoryEnabled(true)
  const metadata = new HarnessMetadataStore(db, new SpaceStore(db))
  const fake = new FakeHarness(metadata)
  const events = new FakeEvents()
  const rootDir = join(dir, 'history')
  const createService = () =>
    new HistoryService({
      db,
      harness: fake.manager,
      settings,
      events,
      dataDir: dir,
      canAccess: () => true,
      log: () => undefined,
      ...(options.maxSnapshotPages !== undefined
        ? { maxSnapshotPages: options.maxSnapshotPages }
        : {}),
    })
  let service = createService()
  let closed = false
  cleanups.push(async () => {
    if (closed) return
    closed = true
    await service.stop()
    closeDatabase(db)
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    dir,
    rootDir,
    db,
    settings,
    metadata,
    fake,
    events,
    get service() {
      return service
    },
    restart: async () => {
      await service.stop()
      service = createService()
      return service
    },
    close: async () => {
      if (closed) return
      closed = true
      await service.stop()
      closeDatabase(db)
      rmSync(dir, { recursive: true, force: true })
    },
    reader: () => new TranscriptLogReader(rootDir),
    store: () => new HistoryMetadataStore(db),
  }
}

function logRead(result: HistoryReadResult) {
  if (!result.enabled) throw new Error('expected enabled log read')
  return result
}

function segmentLines(rootDir: string, threadID: string): string[] {
  const dir = join(rootDir, 'threads', threadID, 'segments')
  const files = readdirSync(dir).filter((name) => name.endsWith('.ndjson'))
  return files.flatMap((file) =>
    readFileSync(join(dir, file), 'utf8').trim().split('\n').filter(Boolean)
  )
}

describe('history capture service', () => {
  it('defaults history capture off and does nothing while disabled', async () => {
    const context = createContext()
    const publicID = context.metadata.ensureThread(HARNESS, 'ses_1')
    context.fake.setMessages('ses_1', [user('m1', 1, 'hello')])
    expect(context.settings.getHistoryEnabled()).toBe(false)
    expect(context.settings.get().history).toBe(false)
    context.service.start()

    context.events.emit(HARNESS, event('thread.idle', 'ses_1'))
    await context.service.flush()
    await context.service.captureThread(publicID)

    expect(context.fake.requests).toHaveLength(0)
    expect(existsSync(join(context.rootDir, 'threads', publicID))).toBe(false)
    expect(context.store().get(publicID)).toBeUndefined()
    expect(context.service.readThread(publicID)).toEqual({
      enabled: false,
      source: 'adapter',
      threadID: publicID,
    })
  })

  it('captures settled messages into JSONL and reads only from the log', async () => {
    const context = createContext()
    const publicID = context.metadata.ensureThread(HARNESS, 'ses_1')
    const messages = [user('m1', 1, 'hello'), assistant('m2', 2, 'hi')]
    context.fake.setMessages('ses_1', messages)
    context.service.start()
    context.settings.setHistoryEnabled(true)
    context.service.refresh()
    await context.service.flush()

    const manifestPath = join(context.rootDir, 'threads', publicID, 'manifest.json')
    expect(existsSync(manifestPath)).toBe(true)
    const lines = segmentLines(context.rootDir, publicID)
    expect(lines).toHaveLength(2)
    expect(lines.map((line) => (JSON.parse(line) as { kind: string }).kind)).toEqual([
      'message',
      'message',
    ])
    const row = context.store().get(publicID)
    expect(row).toMatchObject({ status: 'ready', harnessID: HARNESS, harnessThreadID: 'ses_1' })
    expect(JSON.stringify(row)).not.toContain('hello')
    expect(context.store().get(publicID)?.snapshotDigest).toMatch(/^sha256:/)
    const dbRow = context.db
      .prepare('SELECT * FROM history_threads WHERE thread_id = ?')
      .get(publicID) as Record<string, unknown>
    expect(JSON.stringify(dbRow)).not.toContain('hello')

    context.fake.fail = true
    const requestsBefore = context.fake.requests.length
    const read = logRead(context.service.readThread(publicID))
    expect(context.fake.requests.length).toBe(requestsBefore)
    expect(read).toMatchObject({ source: 'log', status: 'ready' })
    expect(read.snapshot?.status).toBe('complete')
    expect(read.messages.map((message) => message.message)).toEqual(messages)
    expect(context.service.historyEnabled()).toBe(true)
  })

  it('distinguishes pending and incomplete status from an empty ready thread', async () => {
    const context = createContext({ history: true })
    const pendingID = context.metadata.ensureThread(HARNESS, 'ses_pending')
    expect(logRead(context.service.readThread(pendingID))).toMatchObject({
      status: 'pending',
      snapshot: null,
      messages: [],
    })

    const truncatedID = context.metadata.ensureThread(HARNESS, 'ses_truncated')
    context.fake.setMessages('ses_truncated', [user('t1', 1, 'partial')])
    context.fake.truncated = true
    context.service.start()
    await context.service.flush()
    const incomplete = logRead(context.service.readThread(truncatedID))
    expect(incomplete).toMatchObject({
      status: 'incomplete',
      snapshot: null,
      messages: [],
      gap: 'snapshot_truncated',
    })
    expect(incomplete.lastError).toBeTruthy()
    expect(existsSync(join(context.rootDir, 'threads', truncatedID))).toBe(false)

    const emptyID = context.metadata.ensureThread(HARNESS, 'ses_empty')
    context.fake.truncated = false
    context.fake.setMessages('ses_truncated', [user('t1', 1, 'complete')])
    await context.service.captureThread(truncatedID)
    await context.service.captureThread(emptyID)
    const recovered = logRead(context.service.readThread(truncatedID))
    expect(recovered.status).toBe('ready')
    expect(recovered.gap).toBeUndefined()
    const empty = logRead(context.service.readThread(emptyID))
    expect(empty).toMatchObject({ status: 'ready', messages: [] })
    expect(empty.snapshot?.status).toBe('complete')
  })

  it('appends missed and live suffix records without rewriting and reconciles after re-enable', async () => {
    const context = createContext({ history: true })
    const publicID = context.metadata.ensureThread(HARNESS, 'ses_1')
    context.fake.setMessages('ses_1', [user('m1', 1, 'one'), assistant('m2', 2, 'two')])
    context.service.start()
    await context.service.flush()
    expect(context.reader().read(publicID)).toMatchObject({
      revision: 2,
      historyOperationCount: 0,
    })

    context.fake.setMessages('ses_1', [
      user('m1', 1, 'one'),
      assistant('m2', 2, 'two'),
      user('m3', 3, 'three'),
    ])
    context.events.emit(HARNESS, event('thread.step.ended', 'ses_1', { assistantMessageID: 'm2' }))
    await context.service.flush()
    let snapshot = context.reader().read(publicID)
    expect(snapshot).toMatchObject({ revision: 3, historyOperationCount: 0 })
    expect(snapshot.current.map((entry) => entry.recordID)).toHaveLength(3)

    context.settings.setHistoryEnabled(false)
    context.service.refresh()
    context.fake.setMessages('ses_1', [
      user('m1', 1, 'one'),
      assistant('m2', 2, 'two'),
      user('m3', 3, 'three'),
      assistant('m4', 4, 'four'),
    ])
    const requestsWhileDisabled = context.fake.requests.length
    await context.service.captureThread(publicID)
    expect(context.fake.requests.length).toBe(requestsWhileDisabled)

    context.settings.setHistoryEnabled(true)
    context.service.refresh()
    await context.service.flush()
    snapshot = context.reader().read(publicID)
    expect(snapshot).toMatchObject({ revision: 4, historyOperationCount: 0 })
    expect(snapshot.current).toHaveLength(4)

    context.events.emit(HARNESS, event('thread.idle', 'ses_1'))
    await context.service.flush()
    expect(context.reader().read(publicID).revision).toBe(4)
  })

  it('replays duplicate snapshots and replaces edited or undone views deterministically', async () => {
    const context = createContext({ history: true })
    const publicID = context.metadata.ensureThread(HARNESS, 'ses_1')
    const originalAssistant = assistant('m2', 2, 'first')
    context.fake.setMessages('ses_1', [user('m1', 1, 'hello'), originalAssistant])
    context.service.start()
    await context.service.flush()
    expect(context.reader().read(publicID).revision).toBe(2)

    // Edit an existing message and add a new one while history is off.
    context.settings.setHistoryEnabled(false)
    context.service.refresh()
    const editedAssistant = assistant('m2', 2, 'edited')
    context.fake.setMessages('ses_1', [
      user('m1', 1, 'hello'),
      editedAssistant,
      user('m3', 3, 'after'),
    ])
    context.settings.setHistoryEnabled(true)
    context.service.refresh()
    await context.service.flush()
    let snapshot = context.reader().read(publicID)
    expect(snapshot.revision).toBe(5)
    expect(snapshot.historyOperationCount).toBe(1)
    expect(
      snapshot.current.map((entry) => (entry.state === 'resolved' ? entry.message : null))
    ).toEqual([user('m1', 1, 'hello'), editedAssistant, user('m3', 3, 'after')])
    expect(snapshot.supersededMessages).toHaveLength(1)

    // Reconnection backfill replays the same snapshot without adding records.
    const beforeReconnect = context.reader().read(publicID).revision
    context.fake.setOnline(false)
    context.service.sync()
    context.fake.setOnline(true)
    context.service.sync()
    await context.service.flush()
    snapshot = context.reader().read(publicID)
    expect(snapshot.revision).toBe(beforeReconnect)
    expect(snapshot.historyOperationCount).toBe(1)

    // Undo/compaction restores an earlier message and removes the later one.
    context.fake.setMessages('ses_1', [user('m1', 1, 'hello'), originalAssistant])
    await context.service.captureThread(publicID)
    snapshot = context.reader().read(publicID)
    expect(snapshot.revision).toBe(beforeReconnect + 1)
    expect(snapshot.historyOperationCount).toBe(2)
    expect(
      snapshot.current.map((entry) => (entry.state === 'resolved' ? entry.message : null))
    ).toEqual([user('m1', 1, 'hello'), originalAssistant])

    await context.service.captureThread(publicID)
    expect(context.reader().read(publicID).revision).toBe(snapshot.revision)
  })

  it('records a truncated snapshot as incomplete without rewriting the log', async () => {
    const context = createContext({ history: true })
    const publicID = context.metadata.ensureThread(HARNESS, 'ses_1')
    const messages = [user('m1', 1, 'one'), assistant('m2', 2, 'two')]
    context.fake.setMessages('ses_1', messages)
    context.service.start()
    await context.service.flush()
    const before = context.reader().read(publicID)
    expect(before.revision).toBe(2)

    context.fake.truncated = true
    context.fake.setMessages('ses_1', [user('m1', 1, 'one'), user('m3', 3, 'replacement')])
    await context.service.captureThread(publicID)

    const after = context.reader().read(publicID)
    expect(after.revision).toBe(before.revision)
    expect(after.current).toEqual(before.current)
    expect(after.historyOperationCount).toBe(0)
    const read = logRead(context.service.readThread(publicID))
    expect(read).toMatchObject({ status: 'incomplete', gap: 'snapshot_truncated' })
    expect(read.messages.map((message) => message.recordID)).toEqual(
      before.current.map((entry) => entry.recordID)
    )
    expect(context.store().get(publicID)).toMatchObject({
      status: 'incomplete',
      gap: 'snapshot_truncated',
    })
  })

  it('removes logs and metadata on deletion and finishes crashed deletes on start', async () => {
    const context = createContext({ history: true })
    const firstID = context.metadata.ensureThread(HARNESS, 'ses_first')
    const secondID = context.metadata.ensureThread(HARNESS, 'ses_second')
    const thirdID = context.metadata.ensureThread(HARNESS, 'ses_third')
    context.fake.setMessages('ses_first', [user('a1', 1, 'one')])
    context.fake.setMessages('ses_second', [user('b1', 1, 'two')])
    context.fake.setMessages('ses_third', [user('c1', 1, 'three')])
    context.service.start()
    await context.service.flush()

    await context.service.deleteThread(firstID, {
      harnessID: HARNESS,
      harnessThreadID: 'ses_first',
    })
    expect(existsSync(join(context.rootDir, 'threads', firstID))).toBe(false)
    expect(context.store().get(firstID)).toBeUndefined()
    await context.service.deleteThread(firstID)
    expect(deleteTranscriptLog(context.rootDir, firstID)).toBe(false)
    context.fake.removeThread('ses_first')

    // Simulate a crash after writing the metadata tombstone but before removing files.
    context
      .store()
      .markDeleting({ threadID: secondID, harnessID: HARNESS, harnessThreadID: 'ses_second' })
    expect(existsSync(join(context.rootDir, 'threads', secondID))).toBe(true)
    // Simulate a crashed directory rename left in hidden trash.
    mkdirSync(join(context.rootDir, 'threads', '.deleting-orphan'), { recursive: true })
    const restarted = await context.restart()
    restarted.start()
    expect(existsSync(join(context.rootDir, 'threads', secondID))).toBe(false)
    expect(context.store().get(secondID)).toBeUndefined()
    expect(existsSync(join(context.rootDir, 'threads', '.deleting-orphan'))).toBe(false)
    cleanupDeletedTranscriptLogs(context.rootDir)

    // Deletion from the harness event is serialized and removes the log too.
    context.fake.removeThread('ses_third')
    context.events.emit(HARNESS, event('thread.deleted', 'ses_third'))
    await restarted.flush()
    expect(existsSync(join(context.rootDir, 'threads', thirdID))).toBe(false)
    expect(context.store().get(thirdID)).toBeUndefined()
  })

  it('keeps normal live captures incremental and escalates when the anchor changes or vanishes', async () => {
    const context = createContext({ history: true })
    const publicID = context.metadata.ensureThread(HARNESS, 'ses_long')
    const initial = Array.from({ length: 250 }, (_, index) =>
      user(`m${index + 1}`, index + 1, `message ${index + 1}`)
    )
    context.fake.setMessages('ses_long', initial)
    context.service.start()
    await context.service.flush()

    const fullRequests = context.fake.requests.length
    expect(fullRequests).toBeGreaterThanOrEqual(3)
    expect(context.reader().read(publicID).revision).toBe(250)

    // One new message is found after the first newest page; older history is not fetched.
    context.fake.setMessages('ses_long', [...initial, user('m251', 251, 'message 251')])
    context.events.emit(HARNESS, event('thread.step.ended', 'ses_long'))
    await context.service.flush()
    expect(context.fake.requests.length).toBe(fullRequests + 1)
    let snapshot = context.reader().read(publicID)
    expect(snapshot.revision).toBe(251)
    expect(snapshot.current).toHaveLength(251)
    const appended = snapshot.current.at(-1)
    expect(appended?.state === 'resolved' ? appended.message : null).toMatchObject({
      id: 'm251',
      text: 'message 251',
    })
    expect(snapshot.historyOperationCount).toBe(0)

    // A settle with no new messages stays one page and does not rewrite.
    context.events.emit(HARNESS, event('thread.idle', 'ses_long'))
    await context.service.flush()
    expect(context.fake.requests.length).toBe(fullRequests + 2)
    expect(context.reader().read(publicID).revision).toBe(251)

    // Editing the anchor's content makes the suffix untrustworthy, so a bounded full reconcile runs.
    const edited = user('m251', 251, 'edited 251')
    context.fake.setMessages('ses_long', [...initial, edited])
    context.events.emit(HARNESS, event('thread.idle', 'ses_long'))
    await context.service.flush()
    snapshot = context.reader().read(publicID)
    expect(snapshot.historyOperationCount).toBe(1)
    expect(snapshot.current).toHaveLength(251)
    const editedEntry = snapshot.current.at(-1)
    expect(editedEntry?.state === 'resolved' ? editedEntry.message : null).toEqual(edited)

    // Removing the anchor (undo) also falls back to a full snapshot and replaces the view.
    context.fake.setMessages('ses_long', initial)
    context.events.emit(HARNESS, event('thread.idle', 'ses_long'))
    await context.service.flush()
    snapshot = context.reader().read(publicID)
    expect(snapshot.historyOperationCount).toBe(2)
    expect(snapshot.current).toHaveLength(250)
    const restored = snapshot.current.at(-1)
    expect(restored?.state === 'resolved' ? restored.message : null).toMatchObject({
      id: 'm250',
      text: 'message 250',
    })
  })

  it('removes existing history on deletion even while capture is disabled', async () => {
    const context = createContext({ history: true })
    const eventID = context.metadata.ensureThread(HARNESS, 'ses_event_delete')
    const directID = context.metadata.ensureThread(HARNESS, 'ses_direct_delete')
    const crashedID = context.metadata.ensureThread(HARNESS, 'ses_crashed_delete')
    context.fake.setMessages('ses_event_delete', [user('e1', 1, 'event')])
    context.fake.setMessages('ses_direct_delete', [user('d1', 1, 'direct')])
    context.fake.setMessages('ses_crashed_delete', [user('c1', 1, 'crashed')])
    context.service.start()
    await context.service.flush()
    for (const id of [eventID, directID, crashedID]) {
      expect(existsSync(join(context.rootDir, 'threads', id))).toBe(true)
    }

    context.settings.setHistoryEnabled(false)
    context.service.refresh()
    const requestsWhileDisabled = context.fake.requests.length

    context.fake.removeThread('ses_event_delete')
    context.events.emit(HARNESS, event('thread.deleted', 'ses_event_delete'))
    await context.service.flush()
    expect(existsSync(join(context.rootDir, 'threads', eventID))).toBe(false)
    expect(context.store().get(eventID)).toBeUndefined()

    context.fake.removeThread('ses_direct_delete')
    await context.service.deleteThread(directID, {
      harnessID: HARNESS,
      harnessThreadID: 'ses_direct_delete',
    })
    expect(existsSync(join(context.rootDir, 'threads', directID))).toBe(false)
    expect(context.store().get(directID)).toBeUndefined()

    // Crash tombstone cleanup still finishes on start while capture stays off.
    context.fake.removeThread('ses_crashed_delete')
    context.store().markDeleting({
      threadID: crashedID,
      harnessID: HARNESS,
      harnessThreadID: 'ses_crashed_delete',
    })
    const restarted = await context.restart()
    restarted.start()
    expect(existsSync(join(context.rootDir, 'threads', crashedID))).toBe(false)
    expect(context.store().get(crashedID)).toBeUndefined()
    expect(context.fake.requests.length).toBe(requestsWhileDisabled)
  })

  it('serializes concurrent captures per thread and stays idempotent', async () => {
    const context = createContext()
    const publicID = context.metadata.ensureThread(HARNESS, 'ses_1')
    const messages = [user('m1', 1, 'one'), assistant('m2', 2, 'two')]
    context.fake.setMessages('ses_1', messages)
    context.service.start()
    context.settings.setHistoryEnabled(true)
    context.fake.delayMs = 15

    await Promise.all([
      context.service.captureThread(publicID),
      context.service.captureThread(publicID),
      context.service.captureThread(publicID),
    ])

    expect(context.fake.maxActive).toBe(1)
    expect(context.fake.requests).toHaveLength(3)
    const snapshot = context.reader().read(publicID)
    expect(snapshot).toMatchObject({ revision: 2, recordCount: 2, historyOperationCount: 0 })
    expect(snapshot.messages.map((message) => message.recordID)).toHaveLength(2)
  })
})
