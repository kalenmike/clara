import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TranscriptLogReader, TranscriptLogWriter } from '../src/history/log/index.ts'
import type { ThreadManifest } from '../src/history/log/index.ts'

let root: string
const openWriters: TranscriptLogWriter[] = []

function createWriter(
  threadID: string,
  options: { maxSegmentRecords?: number; maxSegmentBytes?: number } = {}
): TranscriptLogWriter {
  const writer = TranscriptLogWriter.create({ rootDir: root, threadID, ...options })
  openWriters.push(writer)
  return writer
}

function openWriter(
  threadID: string,
  options: { maxSegmentRecords?: number; maxSegmentBytes?: number } = {}
): TranscriptLogWriter {
  const writer = TranscriptLogWriter.open({ rootDir: root, threadID, ...options })
  openWriters.push(writer)
  return writer
}

function reader(): TranscriptLogReader {
  return new TranscriptLogReader(root)
}

function readStoredManifest(threadID: string): ThreadManifest {
  return JSON.parse(
    readFileSync(join(root, 'threads', threadID, 'manifest.json'), 'utf8')
  ) as ThreadManifest
}

function writeStoredManifest(threadID: string, manifest: ThreadManifest): void {
  writeFileSync(
    join(root, 'threads', threadID, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  )
}

function threadPath(threadID: string, relative: string): string {
  return join(root, 'threads', threadID, relative)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-transcript-recovery-'))
})

afterEach(() => {
  for (const writer of openWriters.splice(0)) {
    try {
      writer.close()
    } catch {
      // Best-effort test cleanup.
    }
  }
  rmSync(root, { recursive: true, force: true })
})

describe('transcript log crash recovery', () => {
  it('recovers committed active records when the manifest commit lagged behind the segment append', () => {
    const writer = createWriter('thread-1')
    writer.appendMessage({ id: 'm1', message: { text: 'one' } })
    writer.appendMessage({ id: 'm2', message: { text: 'two' } })
    writer.close()

    const manifest = readStoredManifest('thread-1')
    const activePath = threadPath('thread-1', manifest.segments[0].file)
    const activeBytes = readFileSync(activePath)
    const firstNewline = activeBytes.indexOf(0x0a)
    expect(firstNewline).toBeGreaterThan(0)
    const firstLineBytes = firstNewline + 1

    const stale: ThreadManifest = JSON.parse(JSON.stringify(manifest)) as ThreadManifest
    stale.revision = 1
    stale.lastSequence = 1
    stale.recordCount = 1
    stale.messageCount = 1
    stale.segments[0].recordCount = 1
    stale.segments[0].lastSequence = 1
    stale.segments[0].bytes = firstLineBytes
    stale.segments[0].uncompressedBytes = firstLineBytes
    writeStoredManifest('thread-1', stale)
    writeFileSync(threadPath('thread-1', 'manifest.json.123.tmp'), 'interrupted manifest write\n')

    const beforeRepair = reader().read('thread-1')
    expect(beforeRepair.current.map((entry) => entry.recordID)).toEqual(['m1', 'm2'])
    expect(beforeRepair.revision).toBe(2)

    const opened = openWriter('thread-1')
    expect(existsSync(threadPath('thread-1', 'manifest.json.123.tmp'))).toBe(false)
    const repairedManifest = reader().readManifest('thread-1')
    expect(repairedManifest).toMatchObject({
      revision: 2,
      lastSequence: 2,
      recordCount: 2,
      messageCount: 2,
    })
    expect(repairedManifest?.segments[0]).toMatchObject({
      recordCount: 2,
      lastSequence: 2,
      bytes: activeBytes.length,
    })
    const appended = opened.appendMessage({ id: 'm3', message: { text: 'three' } })
    expect(appended.record.sequence).toBe(3)
    opened.close()
    expect(
      reader()
        .read('thread-1')
        .current.map((entry) => entry.recordID)
    ).toEqual(['m1', 'm2', 'm3'])
  })

  it('adopts an unreferenced plain segment written before the manifest commit', () => {
    const writer = createWriter('thread-1', { maxSegmentRecords: 1 })
    writer.appendMessage({ id: 'm1', message: { text: 'one' } })
    writer.appendMessage({ id: 'm2', message: { text: 'two' } })
    writer.close()

    const manifest = readStoredManifest('thread-1')
    expect(manifest.segments).toHaveLength(2)
    expect(manifest.segments[0].sealed).toBe(true)
    expect(existsSync(threadPath('thread-1', manifest.segments[1].file))).toBe(true)

    const stale: ThreadManifest = JSON.parse(JSON.stringify(manifest)) as ThreadManifest
    stale.segments = stale.segments.slice(0, 1)
    stale.revision = 1
    stale.lastSequence = 1
    stale.recordCount = 1
    stale.messageCount = 1
    writeStoredManifest('thread-1', stale)

    const readSnapshot = reader().read('thread-1')
    expect(readSnapshot.current.map((entry) => entry.recordID)).toEqual(['m1', 'm2'])
    expect(readSnapshot.segments).toHaveLength(2)

    const opened = openWriter('thread-1', { maxSegmentRecords: 1 })
    const recovered = reader().readManifest('thread-1')
    expect(recovered).toMatchObject({ revision: 2, recordCount: 2, messageCount: 2 })
    expect(recovered?.segments).toHaveLength(2)
    opened.appendMessage({ id: 'm3', message: { text: 'three' } })
    opened.close()
    const finalSnapshot = reader().read('thread-1')
    expect(finalSnapshot.current.map((entry) => entry.recordID)).toEqual(['m1', 'm2', 'm3'])
    expect(finalSnapshot.segments.map((segment) => segment.sealed)).toEqual([true, true, false])
  })

  it('recovers from an interrupted seal before the manifest swap', () => {
    const writer = createWriter('thread-1')
    writer.appendMessage({ id: 'm1', message: { text: 'one' } })
    writer.appendMessage({ id: 'm2', message: { text: 'two' } })
    writer.close()

    const manifest = readStoredManifest('thread-1')
    const plainPath = threadPath('thread-1', manifest.segments[0].file)
    const orphanGzipPath = threadPath('thread-1', 'segments/seg-000001.ndjson.gz')
    const plainBytes = readFileSync(plainPath)
    writeFileSync(orphanGzipPath, gzipSync(plainBytes))

    expect(
      reader()
        .read('thread-1')
        .current.map((entry) => entry.recordID)
    ).toEqual(['m1', 'm2'])

    const opened = openWriter('thread-1')
    expect(existsSync(orphanGzipPath)).toBe(false)
    expect(existsSync(plainPath)).toBe(true)
    expect(reader().readManifest('thread-1')?.segments[0].sealed).toBe(false)
    expect(opened.snapshot().messages).toHaveLength(2)
    opened.appendMessage({ id: 'm3', message: { text: 'three' } })
    opened.close()
    expect(
      reader()
        .read('thread-1')
        .current.map((entry) => entry.recordID)
    ).toEqual(['m1', 'm2', 'm3'])
  })

  it('recovers from an interrupted seal after the manifest swap and before plain cleanup', () => {
    const writer = createWriter('thread-1')
    writer.appendMessage({ id: 'm1', message: { text: 'one' } })
    writer.appendMessage({ id: 'm2', message: { text: 'two' } })
    writer.sealActiveSegment()
    writer.close()

    const manifest = readStoredManifest('thread-1')
    const sealedPath = threadPath('thread-1', manifest.segments[0].file)
    const plainPath = threadPath('thread-1', 'segments/seg-000001.ndjson')
    const sealedBytes = readFileSync(sealedPath)
    const originalPlain = gunzipSync(sealedBytes)
    writeFileSync(plainPath, originalPlain)

    expect(
      reader()
        .read('thread-1')
        .current.map((entry) => entry.recordID)
    ).toEqual(['m1', 'm2'])
    expect(readFileSync(sealedPath).equals(sealedBytes)).toBe(true)

    const opened = openWriter('thread-1')
    expect(existsSync(plainPath)).toBe(false)
    expect(opened.snapshot().messages).toHaveLength(2)
    opened.appendMessage({ id: 'm3', message: { text: 'three' } })
    opened.close()

    expect(existsSync(threadPath('thread-1', 'segments/seg-000002.ndjson'))).toBe(true)
    expect(readFileSync(sealedPath).equals(sealedBytes)).toBe(true)
    expect(
      reader()
        .read('thread-1')
        .current.map((entry) => entry.recordID)
    ).toEqual(['m1', 'm2', 'm3'])
  })
})
