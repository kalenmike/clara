import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import {
  closeHistoryDatabase,
  historySchemaVersion,
  HISTORY_SCHEMA_VERSION,
  openHistoryDatabase,
  type HistoryDatabase,
} from '../src/history/database.ts'
import { HistoryStore } from '../src/history/store.ts'

let dir: string | undefined
let db: HistoryDatabase | undefined

function open(): HistoryStore {
  dir = mkdtempSync(join(tmpdir(), 'clara-history-'))
  db = openHistoryDatabase(join(dir, 'history.db'))
  return new HistoryStore(db)
}

afterEach(() => {
  if (db) closeHistoryDatabase(db)
  if (dir) rmSync(dir, { recursive: true, force: true })
  db = undefined
  dir = undefined
})

function thread(id: string): ClaraThread {
  return {
    id,
    harnessProjectID: 'hp-1',
    spaceID: 'space-1',
    projectID: 'project-1',
    title: 'Demo thread',
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    outcome: 'succeeded',
    cost: 0.02,
    tokens: { input: 10, output: 20, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 5, idle: 4, archived: 6 },
    location: { directory: '/repo/demo' },
  }
}

function userMessage(id: string, created: number, text: string): ClaraThreadMessage {
  return { id, type: 'user', time: { created }, text }
}

function assistantMessage(id: string, created: number, text: string): ClaraThreadMessage {
  return {
    id,
    type: 'assistant',
    time: { created, completed: created + 1 },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content: [{ type: 'text', text }],
    finish: 'stop',
    cost: 0.01,
    tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
  }
}

describe('history store', () => {
  it('opens its own schema and records thread metadata', () => {
    const store = open()
    expect(historySchemaVersion(db!)).toBe(HISTORY_SCHEMA_VERSION)

    store.upsertThread({
      thread: thread('thread-1'),
      harnessID: 'harness-a',
      harnessThreadID: 'ses_1',
      harnessKind: 'opencode',
      harnessLabel: 'workstation',
      capturedAt: 100,
      source: 'settle',
      status: 'complete',
    })

    const record = store.thread('thread-1')
    expect(record).toMatchObject({
      id: 'thread-1',
      harnessID: 'harness-a',
      harnessThreadID: 'ses_1',
      harnessKind: 'opencode',
      harnessLabel: 'workstation',
      spaceID: 'space-1',
      projectID: 'project-1',
      title: 'Demo thread',
      status: 'complete',
      messageCount: 0,
      capturedAt: 100,
    })
    expect(store.threadByHarness('harness-a', 'ses_1')?.id).toBe('thread-1')
    expect(store.list({ spaceID: 'space-1' })).toHaveLength(1)
    expect(store.list({ harnessID: 'other' })).toHaveLength(0)
  })

  it('upserts messages idempotently and pages them newest first', () => {
    const store = open()
    store.upsertThread({
      thread: thread('thread-1'),
      harnessID: 'harness-a',
      harnessThreadID: 'ses_1',
      capturedAt: 100,
      source: 'settle',
      status: 'complete',
    })

    store.upsertMessages(
      'thread-1',
      [
        userMessage('m1', 1, 'hello'),
        assistantMessage('m2', 2, 'first reply'),
        userMessage('m3', 3, 'again'),
      ],
      101
    )
    store.upsertMessages('thread-1', [assistantMessage('m2', 2, 'edited reply')], 102)

    expect(store.thread('thread-1')?.messageCount).toBe(3)
    expect(store.thread('thread-1')?.lastMessageID).toBe('m3')
    expect(store.maxSeq('thread-1')).toBe(3)
    expect(store.allMessages('thread-1').map((item) => item.message.id)).toEqual(['m1', 'm2', 'm3'])

    const firstPage = store.messages('thread-1', { order: 'desc', limit: 2 })
    expect(firstPage.data.map((message) => message.id)).toEqual(['m3', 'm2'])
    expect(firstPage.cursor.next).not.toBeNull()

    const secondPage = store.messages('thread-1', {
      order: 'desc',
      limit: 2,
      cursor: firstPage.cursor.next ?? undefined,
    })
    expect(secondPage.data.map((message) => message.id)).toEqual(['m1'])
    expect(secondPage.cursor.next).toBeNull()

    const edited = store.messages('thread-1', { order: 'asc', limit: 10 })
    expect(edited.data[1]).toMatchObject({ id: 'm2', type: 'assistant' })
  })

  it('deletes a retained thread and its descendant tree', () => {
    const store = open()
    store.upsertThread({
      thread: thread('parent'),
      harnessID: 'harness-a',
      harnessThreadID: 'ses_parent',
      capturedAt: 100,
      source: 'settle',
      status: 'complete',
    })
    store.upsertThread({
      thread: thread('child'),
      harnessID: 'harness-a',
      harnessThreadID: 'ses_child',
      parentID: 'parent',
      rootID: 'parent',
      capturedAt: 101,
      source: 'settle',
      status: 'complete',
    })
    store.upsertThread({
      thread: thread('grandchild'),
      harnessID: 'harness-a',
      harnessThreadID: 'ses_grandchild',
      parentID: 'child',
      rootID: 'parent',
      capturedAt: 102,
      source: 'settle',
      status: 'complete',
    })

    store.deleteTree('parent')
    expect(store.thread('parent')).toBeUndefined()
    expect(store.thread('child')).toBeUndefined()
    expect(store.thread('grandchild')).toBeUndefined()
  })

  it('cascades messages when a thread is deleted and keeps export metadata', () => {
    const store = open()
    store.upsertThread({
      thread: thread('thread-1'),
      harnessID: 'harness-a',
      harnessThreadID: 'ses_1',
      capturedAt: 100,
      source: 'settle',
      status: 'complete',
    })
    store.upsertMessages('thread-1', [userMessage('m1', 1, 'hello')], 101)
    store.createExport({ id: 'export-1', createdAt: 200, status: 'writing', scope: {} })
    store.updateExport('export-1', {
      status: 'written',
      completedAt: 201,
      path: '/tmp/export-1',
      bytes: 12,
      sha256: 'abc',
      threadCount: 1,
      messageCount: 1,
    })
    store.addExportThread({
      exportID: 'export-1',
      threadID: 'thread-1',
      path: '/tmp/export-1/thread-1.jsonl.gz',
      messageCount: 1,
      lastSeq: store.maxSeq('thread-1'),
      createdAt: 200,
    })
    store.markExported('thread-1', 'export-1', 202)

    expect(store.thread('thread-1')?.lastExportID).toBe('export-1')
    expect(store.thread('thread-1')?.exportedAt).toBe(202)
    expect(store.list({ exported: true })).toHaveLength(1)
    expect(store.listExports()).toHaveLength(1)

    store.deleteMessages('thread-1')
    expect(store.thread('thread-1')?.messageCount).toBe(0)
    expect(store.allMessages('thread-1')).toEqual([])

    store.upsertMessages('thread-1', [userMessage('m2', 2, 'again')], 203)
    store.deleteThread('thread-1')
    expect(store.thread('thread-1')).toBeUndefined()
    expect(store.allMessages('thread-1')).toEqual([])
  })
})
