import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraEvent, ClaraThreadMessage } from '@clara/api-contract'
import type { HarnessEvent } from '../src/harness/events.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { HarnessOfflineError, type HarnessConnection } from '../src/harness/types.ts'
import {
  cleanupDeletedTranscriptLogs,
  deleteTranscriptLog,
  TranscriptLogReader,
} from '../src/history/log/index.ts'
import {
  HistoryService,
  type HistoryEventSource,
  type HistoryReadResult,
  type HistoryScheduler,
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
  holding = false
  blocked: Array<() => void> = []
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
    if (!this.online) throw new HarnessOfflineError()
    if (this.delayMs > 0) {
      this.active += 1
      this.maxActive = Math.max(this.maxActive, this.active)
      await new Promise((resolve) => setTimeout(resolve, this.delayMs))
      this.active -= 1
    }
    if (this.holding) {
      await new Promise<void>((resolve) => this.blocked.push(resolve))
    }
    if (!this.online) throw new HarnessOfflineError()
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

function createContext(
  options: {
    history?: boolean
    backfillOnStart?: boolean
    maxSnapshotPages?: number
    scheduler?: HistoryScheduler
    log?: (message: string, detail?: unknown) => void
  } = {}
) {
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
      backfillOnStart: options.backfillOnStart ?? true,
      db,
      harness: fake.manager,
      settings,
      events,
      dataDir: dir,
      canAccess: () => true,
      log: options.log ?? (() => undefined),
      ...(options.maxSnapshotPages !== undefined
        ? { maxSnapshotPages: options.maxSnapshotPages }
        : {}),
      ...(options.scheduler ? { scheduler: options.scheduler } : {}),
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

async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for condition')
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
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
    expect(row).toMatchObject({
      status: 'ready',
      harnessID: HARNESS,
      harnessThreadID: 'ses_1',
      fallbackTitle: 'hello',
      latestMessage: { preview: 'hi', author: 'build' },
      projectionPresent: true,
    })
    expect(context.store().get(publicID)?.snapshotDigest).toMatch(/^sha256:/)
    const dbRow = context.db
      .prepare('SELECT * FROM history_threads WHERE thread_id = ?')
      .get(publicID) as Record<string, unknown>
    expect(dbRow).toMatchObject({
      fallback_title: 'hello',
      latest_message_preview: 'hi',
      latest_message_author: 'build',
    })
    expect(Object.keys(dbRow)).not.toContain('message_json')
    expect(Object.keys(dbRow)).not.toContain('message_body')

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
    expect(context.metadata.threadForPublicId(thirdID)).toBeUndefined()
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

  it('seals old archived segments idempotently and appends a new segment after unarchive', async () => {
    const scheduler: HistoryScheduler = {
      now: () => Date.now(),
      setTimeout: () => ({}),
      clearTimeout: () => undefined,
    }
    const context = createContext({ history: true, scheduler })
    context.settings.setHistoryPolicy({ archiveSealDays: 0, retentionDays: 0 })
    const publicID = context.metadata.ensureThread(HARNESS, 'ses_archived')
    context.fake.setMessages('ses_archived', [
      user('u1', 1, 'secret body'),
      assistant('a1', 2, 'reply'),
    ])
    context.service.start()
    await context.service.flush()

    const manifestBefore = context.reader().readManifest(publicID)!
    expect(manifestBefore.segments).toHaveLength(1)
    expect(manifestBefore.segments[0]?.sealed).toBe(false)
    const plainPath = join(context.rootDir, 'threads', publicID, manifestBefore.segments[0]!.file)
    const plainBytes = readFileSync(plainPath)

    const archivedAt = 1_000_000
    context.db
      .prepare('UPDATE clara_threads SET archived_at = ? WHERE id = ?')
      .run(archivedAt, publicID)
    context.settings.setHistoryPolicy({ archiveSealDays: 30, retentionDays: 0 })
    const now = archivedAt + 31 * 24 * 60 * 60 * 1000
    const first = await context.service.runMaintenance({ now })
    expect(first).toMatchObject({
      status: 'succeeded',
      lastRunAt: now,
      details: { archiveSealDays: 30, retentionDays: 0, sealed: 1, archiveFailed: 0 },
    })
    expect(JSON.stringify(first)).not.toContain('secret body')
    expect(context.service.maintenanceStatus()).toEqual(first)
    const statusRow = context.db
      .prepare('SELECT status, last_run_at, last_error, details_json FROM history_maintenance')
      .get() as Record<string, unknown>
    expect(statusRow).toMatchObject({ status: 'succeeded', last_run_at: now })
    expect(JSON.stringify(statusRow)).not.toContain('secret body')

    const manifestSealed = context.reader().readManifest(publicID)!
    expect(manifestSealed.segments).toHaveLength(1)
    expect(manifestSealed.segments[0]).toMatchObject({ sealed: true, compression: 'gzip' })
    const sealedPath = join(context.rootDir, 'threads', publicID, manifestSealed.segments[0]!.file)
    const sealedBytes = readFileSync(sealedPath)
    expect(existsSync(plainPath)).toBe(false)

    const second = await context.service.runMaintenance({ now: now + 1_000 })
    expect(second).toMatchObject({ status: 'succeeded', details: { sealed: 0 } })
    expect(second.details.archiveSkipped).toBe(1)
    expect(readFileSync(sealedPath).equals(sealedBytes)).toBe(true)

    // A crash after the manifest swap but before plain cleanup is repaired by
    // the next pass without rewriting the sealed segment.
    writeFileSync(plainPath, plainBytes)
    const repaired = await context.service.runMaintenance({ now: now + 2_000 })
    expect(repaired.status).toBe('succeeded')
    expect(existsSync(plainPath)).toBe(false)
    expect(readFileSync(sealedPath).equals(sealedBytes)).toBe(true)

    // Unarchive never decompresses or rewrites the sealed file; the next append
    // starts a fresh active segment.
    context.metadata.setArchived(HARNESS, 'ses_archived', false)
    context.fake.setMessages('ses_archived', [
      user('u1', 1, 'secret body'),
      assistant('a1', 2, 'reply'),
      user('u3', 3, 'after reopen'),
    ])
    await context.service.captureThread(publicID)
    const manifestAfter = context.reader().readManifest(publicID)!
    expect(manifestAfter.segments.map((segment) => segment.sealed)).toEqual([true, false])
    expect(manifestAfter.segments[1]?.file).toBe('segments/seg-000002.ndjson')
    expect(existsSync(plainPath)).toBe(false)
    expect(readFileSync(sealedPath).equals(sealedBytes)).toBe(true)
    expect(context.reader().read(publicID).current).toHaveLength(3)
  })

  it('removes history older than the retention age while keeping live threads and recent logs', async () => {
    const scheduler: HistoryScheduler = {
      now: () => Date.now(),
      setTimeout: () => ({}),
      clearTimeout: () => undefined,
    }
    const context = createContext({ history: true, scheduler })
    context.settings.setHistoryPolicy({ archiveSealDays: 0, retentionDays: 0 })
    const oldID = context.metadata.ensureThread(HARNESS, 'ses_old')
    const recentID = context.metadata.ensureThread(HARNESS, 'ses_recent')
    context.fake.setMessages('ses_old', [user('o1', 1, 'old')])
    context.fake.setMessages('ses_recent', [user('r1', 1, 'recent')])
    context.service.start()
    await context.service.flush()

    const now = Date.now()
    const oldTime = now - 60 * 24 * 60 * 60 * 1000
    const manifestPath = join(context.rootDir, 'threads', oldID, 'manifest.json')
    const oldManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      updatedAt: number
    }
    oldManifest.updatedAt = oldTime
    writeFileSync(manifestPath, `${JSON.stringify(oldManifest, null, 2)}\n`)
    context.db
      .prepare('UPDATE history_threads SET updated_at = ?, last_capture_at = ? WHERE thread_id = ?')
      .run(oldTime, oldTime, oldID)

    const disabled = await context.service.runMaintenance({ now })
    expect(disabled.status).toBe('succeeded')
    expect(disabled.details.retentionRemoved).toBe(0)
    expect(existsSync(join(context.rootDir, 'threads', oldID))).toBe(true)

    // Turning capture off keeps saved logs.
    context.settings.setHistoryEnabled(false)
    context.service.refresh()
    await context.service.runMaintenance({ now })
    expect(existsSync(join(context.rootDir, 'threads', oldID))).toBe(true)

    context.settings.setHistoryPolicy({ archiveSealDays: 0, retentionDays: 30 })
    const removed = await context.service.runMaintenance({ now })
    expect(removed).toMatchObject({ status: 'succeeded', details: { retentionRemoved: 1 } })
    expect(removed.details.retentionFailed).toBe(0)
    expect(existsSync(join(context.rootDir, 'threads', oldID))).toBe(false)
    expect(context.store().get(oldID)).toBeUndefined()
    expect(existsSync(join(context.rootDir, 'threads', recentID))).toBe(true)
    expect(context.store().get(recentID)).toBeDefined()
    const liveRows = context.db
      .prepare('SELECT id FROM clara_threads WHERE id IN (?, ?) ORDER BY id')
      .all(oldID, recentID) as Array<{ id: string }>
    expect(liveRows).toHaveLength(2)
  })

  it('clears one thread or all saved history through tombstones without deleting live threads', async () => {
    const scheduler: HistoryScheduler = {
      now: () => Date.now(),
      setTimeout: () => ({}),
      clearTimeout: () => undefined,
    }
    const context = createContext({ history: true, scheduler })
    const firstID = context.metadata.ensureThread(HARNESS, 'ses_clear_first')
    const secondID = context.metadata.ensureThread(HARNESS, 'ses_clear_second')
    context.fake.setMessages('ses_clear_first', [user('c1', 1, 'one')])
    context.fake.setMessages('ses_clear_second', [user('c2', 1, 'two')])
    context.service.start()
    await context.service.flush()

    expect(await context.service.clearThread(firstID)).toBe(true)
    expect(await context.service.clearThread(firstID)).toBe(false)
    expect(existsSync(join(context.rootDir, 'threads', firstID))).toBe(false)
    expect(context.store().get(firstID)).toBeUndefined()
    expect(existsSync(join(context.rootDir, 'threads', secondID))).toBe(true)
    expect(context.store().get(secondID)).toBeDefined()
    expect(context.db.prepare('SELECT COUNT(*) AS count FROM clara_threads').get()).toEqual({
      count: 2,
    })

    expect(await context.service.clearAll()).toBe(1)
    expect(await context.service.clearAll()).toBe(0)
    expect(existsSync(join(context.rootDir, 'threads', secondID))).toBe(false)
    expect(context.store().get(secondID)).toBeUndefined()
    expect(context.db.prepare('SELECT COUNT(*) AS count FROM clara_threads').get()).toEqual({
      count: 2,
    })

    // A crashed clear leaves a tombstone that start finishes recovering.
    const crashedID = context.metadata.ensureThread(HARNESS, 'ses_clear_crashed')
    context.fake.setMessages('ses_clear_crashed', [user('c3', 1, 'three')])
    await context.service.captureThread(crashedID)
    context.store().markDeleting({
      threadID: crashedID,
      harnessID: HARNESS,
      harnessThreadID: 'ses_clear_crashed',
    })
    const restarted = await context.restart()
    restarted.start()
    expect(existsSync(join(context.rootDir, 'threads', crashedID))).toBe(false)
    expect(context.store().get(crashedID)).toBeUndefined()
  })

  it('seeds a forked child from the parent committed view without calling the adapter', async () => {
    const context = createContext({ history: true })
    const parentID = context.metadata.ensureThread(HARNESS, 'ses_seed_parent')
    const messages = [user('m1', 1, 'one'), assistant('m2', 2, 'two'), user('m3', 3, 'three')]
    context.fake.setMessages('ses_seed_parent', messages)
    context.service.start()
    await context.service.flush()
    const childID = context.metadata.ensureThread(HARNESS, 'ses_seed_child')
    const parentBefore = context.reader().read(parentID)
    const requestsBefore = context.fake.requests.length
    context.fake.online = false

    const input = {
      parentThreadID: parentID,
      childThreadID: childID,
      harnessID: HARNESS,
      harnessThreadID: 'ses_seed_child',
    }
    expect(await context.service.seedForkedThread(input)).toBe(true)
    expect(context.fake.requests.length).toBe(requestsBefore)

    const read = logRead(context.service.readThread(childID))
    expect(read).toMatchObject({ source: 'log', status: 'ready' })
    expect(read.messages.map((message) => message.message)).toEqual(messages)
    expect(context.store().get(childID)).toMatchObject({
      status: 'ready',
      harnessID: HARNESS,
      harnessThreadID: 'ses_seed_child',
      messageCount: 3,
    })
    expect(context.reader().read(parentID)).toEqual(parentBefore)
    // An existing child log is never overwritten by a repeated seed.
    expect(await context.service.seedForkedThread(input)).toBe(false)
    expect(context.reader().read(childID).revision).toBe(read.snapshot?.revision)
  })

  it('seeds only the exclusive before prefix and refuses a missing boundary', async () => {
    const context = createContext({ history: true })
    const parentID = context.metadata.ensureThread(HARNESS, 'ses_before_parent')
    const messages = [
      user('m1', 1, 'one'),
      assistant('m2', 2, 'two'),
      user('m3', 3, 'three'),
      assistant('m4', 4, 'four'),
    ]
    context.fake.setMessages('ses_before_parent', messages)
    context.service.start()
    await context.service.flush()
    const parentBefore = context.reader().read(parentID)

    const boundedID = context.metadata.ensureThread(HARNESS, 'ses_before_bounded')
    expect(
      await context.service.seedForkedThread({
        parentThreadID: parentID,
        childThreadID: boundedID,
        harnessID: HARNESS,
        harnessThreadID: 'ses_before_bounded',
        before: 'm3',
      })
    ).toBe(true)
    expect(
      logRead(context.service.readThread(boundedID)).messages.map((message) => message.message)
    ).toEqual(messages.slice(0, 2))
    expect(context.reader().read(parentID)).toEqual(parentBefore)

    const missingID = context.metadata.ensureThread(HARNESS, 'ses_before_missing')
    expect(
      await context.service.seedForkedThread({
        parentThreadID: parentID,
        childThreadID: missingID,
        harnessID: HARNESS,
        harnessThreadID: 'ses_before_missing',
        before: 'not-there',
      })
    ).toBe(false)
    expect(context.store().get(missingID)).toBeUndefined()
    expect(existsSync(join(context.rootDir, 'threads', missingID))).toBe(false)
    expect(logRead(context.service.readThread(missingID))).toMatchObject({
      status: 'pending',
      messages: [],
    })

    // Duplicate IDs are resolved deterministically by current-view position.
    const duplicateID = context.metadata.ensureThread(HARNESS, 'ses_before_duplicates')
    context.fake.setMessages('ses_before_parent', [
      user('dup', 1, 'first'),
      user('dup', 2, 'second'),
      user('tail', 3, 'tail'),
    ])
    await context.service.captureThread(parentID)
    expect(
      await context.service.seedForkedThread({
        parentThreadID: parentID,
        childThreadID: duplicateID,
        harnessID: HARNESS,
        harnessThreadID: 'ses_before_duplicates',
        before: 'tail',
      })
    ).toBe(true)
    expect(
      logRead(context.service.readThread(duplicateID)).messages.map((message) => message.message)
    ).toEqual([user('dup', 1, 'first'), user('dup', 2, 'second')])
  })

  it('returns not seeded for pending, missing, or deleting parents and falls back to capture', async () => {
    const context = createContext({ history: true })
    context.fake.online = false
    context.service.start()
    await context.service.flush()

    const pendingParent = context.metadata.ensureThread(HARNESS, 'ses_pending_parent')
    const childID = context.metadata.ensureThread(HARNESS, 'ses_fallback_child')
    expect(
      await context.service.seedForkedThread({
        parentThreadID: pendingParent,
        childThreadID: childID,
        harnessID: HARNESS,
        harnessThreadID: 'ses_fallback_child',
      })
    ).toBe(false)
    expect(existsSync(join(context.rootDir, 'threads', childID))).toBe(false)

    const missingChild = context.metadata.ensureThread(HARNESS, 'ses_missing_parent_child')
    expect(
      await context.service.seedForkedThread({
        parentThreadID: 'not-a-public-thread',
        childThreadID: missingChild,
        harnessID: HARNESS,
        harnessThreadID: 'ses_missing_parent_child',
      })
    ).toBe(false)

    context.fake.online = true
    context.fake.setMessages('ses_fallback_child', [user('c1', 1, 'from adapter')])
    await context.service.captureThread(childID)
    expect(
      logRead(context.service.readThread(childID)).messages.map((message) => message.message)
    ).toEqual([user('c1', 1, 'from adapter')])

    const deletingParent = context.metadata.ensureThread(HARNESS, 'ses_deleting_parent')
    context.fake.setMessages('ses_deleting_parent', [user('p1', 1, 'parent')])
    await context.service.captureThread(deletingParent)
    context.store().markDeleting({
      threadID: deletingParent,
      harnessID: HARNESS,
      harnessThreadID: 'ses_deleting_parent',
    })
    const childFromDeleting = context.metadata.ensureThread(HARNESS, 'ses_deleting_child')
    expect(
      await context.service.seedForkedThread({
        parentThreadID: deletingParent,
        childThreadID: childFromDeleting,
        harnessID: HARNESS,
        harnessThreadID: 'ses_deleting_child',
      })
    ).toBe(false)
  })

  it('keeps seeded messages when the adapter returns an empty or shorter fork copy', async () => {
    const context = createContext({ history: true })
    const parentID = context.metadata.ensureThread(HARNESS, 'ses_guard_parent')
    const parentMessages = [user('m1', 1, 'one'), assistant('m2', 2, 'two'), user('m3', 3, 'three')]
    context.fake.setMessages('ses_guard_parent', parentMessages)
    context.service.start()
    await context.service.flush()
    const childID = context.metadata.ensureThread(HARNESS, 'ses_guard_child')
    expect(
      await context.service.seedForkedThread({
        parentThreadID: parentID,
        childThreadID: childID,
        harnessID: HARNESS,
        harnessThreadID: 'ses_guard_child',
        before: 'm3',
      })
    ).toBe(true)
    const seededView = parentMessages.slice(0, 2)

    context.fake.setMessages('ses_guard_child', [])
    await context.service.captureThread(childID)
    expect(
      logRead(context.service.readThread(childID)).messages.map((message) => message.message)
    ).toEqual(seededView)
    expect(context.reader().read(childID).historyOperationCount).toBe(0)

    context.fake.setMessages('ses_guard_child', [parentMessages[0]!])
    await context.service.captureThread(childID)
    let read = logRead(context.service.readThread(childID))
    expect(read.messages.map((message) => message.message)).toEqual(seededView)
    expect(read.status).toBe('ready')

    const childReply = assistant('c1', 10, 'child reply')
    context.fake.setMessages('ses_guard_child', [...seededView, childReply])
    await context.service.captureThread(childID)
    read = logRead(context.service.readThread(childID))
    expect(read.messages.map((message) => message.message)).toEqual([...seededView, childReply])
    expect(context.reader().read(childID).historyOperationCount).toBe(0)
  })

  it('trims extra boundary messages from a lagging copy and then tracks child activity', async () => {
    const context = createContext({ history: true })
    const parentID = context.metadata.ensureThread(HARNESS, 'ses_trim_parent')
    const parentMessages = [user('m1', 1, 'one'), assistant('m2', 2, 'two'), user('m3', 3, 'three')]
    context.fake.setMessages('ses_trim_parent', parentMessages)
    context.service.start()
    await context.service.flush()
    const childID = context.metadata.ensureThread(HARNESS, 'ses_trim_child')
    expect(
      await context.service.seedForkedThread({
        parentThreadID: parentID,
        childThreadID: childID,
        harnessID: HARNESS,
        harnessThreadID: 'ses_trim_child',
        before: 'm3',
      })
    ).toBe(true)

    // Adapter includes the excluded boundary message in its initial copy.
    context.fake.setMessages('ses_trim_child', parentMessages)
    await context.service.captureThread(childID)
    expect(
      logRead(context.service.readThread(childID)).messages.map((message) => message.message)
    ).toEqual(parentMessages.slice(0, 2))

    const childMessage = user('m4', 10, 'child follow-up')
    context.fake.setMessages('ses_trim_child', [...parentMessages.slice(0, 2), childMessage])
    await context.service.captureThread(childID)
    expect(
      logRead(context.service.readThread(childID)).messages.map((message) => message.message)
    ).toEqual([...parentMessages.slice(0, 2), childMessage])
  })

  it('seeds on thread.forked events and reconciles the child capture backstop', async () => {
    const context = createContext({ history: true })
    context.metadata.ensureThread(HARNESS, 'ses_event_parent')
    const parentMessages = [user('m1', 1, 'one'), assistant('m2', 2, 'two'), user('m3', 3, 'three')]
    context.fake.setMessages('ses_event_parent', parentMessages)
    context.service.start()
    await context.service.flush()
    const childID = context.metadata.ensureThread(HARNESS, 'ses_event_child')
    context.fake.requests.length = 0
    context.fake.setMessages('ses_event_child', [])

    context.events.emit(
      HARNESS,
      event('thread.forked', 'ses_event_child', {
        parentID: 'ses_event_parent',
        boundary: { type: 'before', messageID: 'm3' },
      })
    )
    await waitFor(() => context.store().get(childID)?.status === 'ready')
    await new Promise((resolve) => setTimeout(resolve, 5))
    await context.service.flush()
    expect(
      context.fake.requests.some((request) => request.path === '/threads/ses_event_child/messages')
    ).toBe(true)
    expect(
      logRead(context.service.readThread(childID)).messages.map((message) => message.message)
    ).toEqual(parentMessages.slice(0, 2))

    const reply = assistant('c1', 20, 'event child reply')
    context.fake.setMessages('ses_event_child', [...parentMessages.slice(0, 2), reply])
    await context.service.captureThread(childID)
    expect(
      logRead(context.service.readThread(childID)).messages.map((message) => message.message)
    ).toEqual([...parentMessages.slice(0, 2), reply])
  })

  it('captures a forked event child when parent seeding is unavailable', async () => {
    const context = createContext({ history: true })
    const childID = context.metadata.ensureThread(HARNESS, 'ses_event_fallback')
    context.fake.setMessages('ses_event_fallback', [user('f1', 1, 'event fallback')])
    context.service.start()
    await context.service.flush()
    context.fake.requests.length = 0

    context.events.emit(
      HARNESS,
      event('thread.forked', 'ses_event_fallback', {
        parentID: 'ses_unknown_parent',
        boundary: { type: 'before', messageID: 'm2' },
      })
    )
    await new Promise((resolve) => setTimeout(resolve, 5))
    await context.service.flush()
    expect(
      context.fake.requests.some(
        (request) => request.path === '/threads/ses_event_fallback/messages'
      )
    ).toBe(true)
    expect(
      logRead(context.service.readThread(childID)).messages.map((message) => message.message)
    ).toEqual([user('f1', 1, 'event fallback')])
  })

  it('runs manual and fork captures ahead of backfill waiters when slots are saturated', async () => {
    const context = createContext({ history: true })
    context.fake.holding = true
    for (let index = 0; index < 7; index += 1) {
      const threadID = context.metadata.ensureThread(HARNESS, `ses_backfill_${index}`)
      context.fake.setMessages(`ses_backfill_${index}`, [user(`b${index}`, 1, `backfill ${index}`)])
      expect(threadID).toBeTruthy()
    }

    context.service.start()
    await waitFor(() => context.fake.blocked.length === 4)
    expect(context.fake.requests).toHaveLength(4)

    const manualID = context.metadata.ensureThread(HARNESS, 'ses_priority_manual')
    context.fake.setMessages('ses_priority_manual', [user('m1', 1, 'manual')])
    const forkID = context.metadata.ensureThread(HARNESS, 'ses_priority_fork')
    context.fake.setMessages('ses_priority_fork', [user('f1', 1, 'fork')])
    const manual = context.service.captureThread(manualID)
    const forked = context.service.captureHarnessThread(HARNESS, 'ses_priority_fork', 'fork')
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(context.fake.requests).toHaveLength(4)

    context.fake.blocked.shift()?.()
    await waitFor(() => context.fake.requests.length >= 5)
    expect(context.fake.requests[4]?.path).toBe('/threads/ses_priority_manual/messages')

    context.fake.blocked.shift()?.()
    await waitFor(() => context.fake.requests.length >= 6)
    expect(context.fake.requests[5]?.path).toBe('/threads/ses_priority_fork/messages')

    context.fake.holding = false
    while (context.fake.blocked.length > 0) context.fake.blocked.shift()?.()
    await Promise.all([manual, forked])
    await context.service.flush()
    expect(
      logRead(context.service.readThread(forkID)).messages.map((message) => message.message)
    ).toEqual([user('f1', 1, 'fork')])
  })

  it('persists list projections for full snapshots, incremental captures, and seeded forks', async () => {
    const context = createContext({ history: true })
    const parentID = context.metadata.ensureThread(HARNESS, 'ses_projection_parent')
    context.fake.setMessages('ses_projection_parent', [
      user('m1', 1, 'First prompt\nmore detail'),
      assistant('m2', 2, 'first reply'),
    ])
    context.service.start()
    await context.service.flush()
    expect(context.store().get(parentID)).toMatchObject({
      fallbackTitle: 'First prompt',
      latestMessage: { preview: 'first reply', author: 'build' },
      projectionPresent: true,
    })

    context.fake.setMessages('ses_projection_parent', [
      user('m1', 1, 'First prompt\nmore detail'),
      assistant('m2', 2, 'first reply'),
      user('m3', 3, 'follow up'),
    ])
    context.events.emit(HARNESS, event('thread.step.ended', 'ses_projection_parent'))
    await context.service.flush()
    expect(context.store().get(parentID)).toMatchObject({
      fallbackTitle: 'First prompt',
      latestMessage: { preview: 'follow up', author: 'user' },
    })

    const childID = context.metadata.ensureThread(HARNESS, 'ses_projection_child')
    expect(
      await context.service.seedForkedThread({
        parentThreadID: parentID,
        childThreadID: childID,
        harnessID: HARNESS,
        harnessThreadID: 'ses_projection_child',
        before: 'm3',
      })
    ).toBe(true)
    expect(context.store().get(childID)).toMatchObject({
      fallbackTitle: 'First prompt',
      latestMessage: { preview: 'first reply', author: 'build' },
      projectionPresent: true,
    })
  })

  it('deduplicates concurrent reconcileHarness backfills per harness', async () => {
    const context = createContext({ history: true })
    context.fake.online = false
    context.service.start()
    for (const suffix of ['one', 'two']) {
      const publicID = context.metadata.ensureThread(HARNESS, `ses_dedup_${suffix}`)
      context.fake.setMessages(`ses_dedup_${suffix}`, [user(`${suffix}-u1`, 1, `prompt ${suffix}`)])
      expect(publicID).toBeTruthy()
    }
    context.fake.requests.length = 0
    context.fake.delayMs = 10
    context.fake.online = true

    const first = context.service.reconcileHarness(HARNESS)
    const second = context.service.reconcileHarness(HARNESS)
    expect(second).toBe(first)
    await Promise.all([first, second])

    const paths = context.fake.requests.map((request) => request.path).sort()
    expect(paths).toEqual(['/threads/ses_dedup_one/messages', '/threads/ses_dedup_two/messages'])
    expect(
      context
        .store()
        .list()
        .map((row) => row.status)
    ).toEqual(['ready', 'ready'])
  })

  it('leaves threads pending without capture failures when the adapter goes offline mid-backfill', async () => {
    const logs: string[] = []
    const context = createContext({
      history: true,
      log: (message) => logs.push(message),
    })
    context.fake.holding = true
    const firstID = context.metadata.ensureThread(HARNESS, 'ses_offline_one')
    const secondID = context.metadata.ensureThread(HARNESS, 'ses_offline_two')
    context.fake.setMessages('ses_offline_one', [user('o1', 1, 'offline one')])
    context.fake.setMessages('ses_offline_two', [user('o2', 1, 'offline two')])

    context.service.start()
    await waitFor(() => context.fake.blocked.length === 2)
    context.fake.online = false
    context.fake.holding = false
    while (context.fake.blocked.length > 0) context.fake.blocked.shift()?.()
    await context.service.flush()

    for (const threadID of [firstID, secondID]) {
      const row = context.store().get(threadID)
      expect(row?.status).toBe('pending')
      expect(row?.gap).toBeUndefined()
      expect(row?.lastError).toBeUndefined()
    }
    expect(logs.some((message) => message.includes('thread history capture failed'))).toBe(false)
  })

  it('still marks real capture failures incomplete and logs them', async () => {
    const logs: string[] = []
    const context = createContext({
      history: true,
      log: (message) => logs.push(message),
    })
    const publicID = context.metadata.ensureThread(HARNESS, 'ses_real_failure')
    context.fake.setMessages('ses_real_failure', [user('r1', 1, 'real failure')])
    context.service.start()
    await context.service.flush()

    context.fake.fail = true
    await context.service.captureThread(publicID)

    expect(context.store().get(publicID)).toMatchObject({
      status: 'incomplete',
      gap: 'capture_failed',
    })
    expect(logs.some((message) => message.includes('thread history capture failed'))).toBe(true)
  })
  it('does not backfill every known thread on startup unless explicitly opted in', async () => {
    const context = createContext({ history: true, backfillOnStart: false })
    const publicID = context.metadata.ensureThread(HARNESS, 'ses_1')
    context.fake.setMessages('ses_1', [user('m1', 1, 'hello')])
    context.service.start()
    await context.service.flush()

    expect(context.fake.requests).toEqual([])
    expect(existsSync(join(context.rootDir, 'threads', publicID, 'manifest.json'))).toBe(false)
    expect(context.store().get(publicID)).toBeUndefined()
  })
})
