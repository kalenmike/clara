import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import {
  closeHistoryDatabase,
  openHistoryDatabase,
  type HistoryDatabase,
} from '../src/history/database.ts'
import { HistoryExportEmptyError, HistoryExporter } from '../src/history/export.ts'
import { HistoryStore } from '../src/history/store.ts'

let dir: string | undefined
let db: HistoryDatabase | undefined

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
    title: `Thread ${id}`,
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory: '/repo/demo' },
  }
}

function message(id: string, created: number): ClaraThreadMessage {
  return { id, type: 'user', time: { created }, text: `message ${id}` }
}

function setup(): { store: HistoryStore; exporter: HistoryExporter } {
  dir = mkdtempSync(join(tmpdir(), 'clara-history-export-'))
  db = openHistoryDatabase(join(dir, 'history.db'))
  const store = new HistoryStore(db)
  return { store, exporter: new HistoryExporter({ store, dataDir: dir }) }
}

describe('history export', () => {
  it('writes per-thread NDJSON gzip and clears messages but keeps the tombstone', async () => {
    const { store, exporter } = setup()
    store.upsertThread({
      thread: thread('thread-1'),
      harnessID: 'harness-a',
      harnessThreadID: 'ses_1',
      capturedAt: 100,
      source: 'settle',
      status: 'complete',
    })
    store.upsertMessages('thread-1', [message('m1', 1), message('m2', 2)], 101)

    const started = exporter.start({ clear: true })
    await exporter.stop()

    const record = store.thread('thread-1')!
    expect(record.messageCount).toBe(0)
    expect(record.exportedAt).toBeDefined()
    expect(record.lastExportID).toBe(started.id)
    expect(record.lastMessageID).toBe('m2')
    expect(record.location?.directory).toBe('/repo/demo')

    const exportRecord = exporter.get(started.id)!
    expect(exportRecord.status).toBe('cleared')
    expect(exportRecord.threadCount).toBe(1)
    expect(exportRecord.messageCount).toBe(2)

    const path = exporter.threadFile(started.id, 'thread-1')
    expect(path).toBeDefined()
    const lines = gunzipSync(readFileSync(path!)).toString('utf8').trim().split('\n')
    expect(JSON.parse(lines[0]!)).toMatchObject({ type: 'thread' })
    expect(JSON.parse(lines[1]!)).toMatchObject({ type: 'message' })
    expect(existsSync(join(dir!, 'history', 'exports', started.id, 'manifest.json'))).toBe(true)

    expect(await exporter.threadMessages(started.id, 'thread-1')).toHaveLength(2)
    expect(store.allMessages('thread-1')).toEqual([])
  })

  it('keeps messages when clear is off and refuses an empty export', async () => {
    const { store, exporter } = setup()
    store.upsertThread({
      thread: thread('thread-1'),
      harnessID: 'harness-a',
      harnessThreadID: 'ses_1',
      capturedAt: 100,
      source: 'settle',
      status: 'complete',
    })
    store.upsertMessages('thread-1', [message('m1', 1)], 101)

    exporter.start({ clear: false })
    await exporter.stop()
    expect(store.thread('thread-1')?.messageCount).toBe(1)
    expect(store.thread('thread-1')?.exportedAt).toBeDefined()

    store.clearMessages('thread-1', 'last-export', Date.now())
    expect(() => exporter.start({ clear: true })).toThrow(HistoryExportEmptyError)
  })
})
