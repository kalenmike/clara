import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  hashMessageContent,
  InvalidTranscriptInputError,
  RecordConflictError,
  StaleBaseRevisionError,
  ThreadExistsError,
  ThreadNotFoundError,
  TranscriptError,
  TranscriptIntegrityError,
  TranscriptLockedError,
  TranscriptLogReader,
  TranscriptLogWriter,
} from '../src/history/log/index.ts'

const THREAD = 'thread-1'

let root: string
const openWriters: TranscriptLogWriter[] = []

function createWriter(
  threadID = THREAD,
  options: { maxSegmentRecords?: number; maxSegmentBytes?: number } = {}
): TranscriptLogWriter {
  const writer = TranscriptLogWriter.create({ rootDir: root, threadID, ...options })
  openWriters.push(writer)
  return writer
}

function openWriter(threadID = THREAD): TranscriptLogWriter {
  const writer = TranscriptLogWriter.open({ rootDir: root, threadID })
  openWriters.push(writer)
  return writer
}

function reader(): TranscriptLogReader {
  return new TranscriptLogReader(root)
}

function manifestOf(threadID = THREAD) {
  const manifest = reader().readManifest(threadID)
  if (!manifest) throw new Error(`missing manifest for ${threadID}`)
  return manifest
}

function threadPath(threadID: string, relative: string): string {
  return join(root, 'threads', threadID, relative)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-transcript-'))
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

describe('transcript log core', () => {
  it('appends immutable messages, reopens, lists manifests, and uses restrictive permissions', () => {
    const writer = createWriter()
    const first = writer.appendMessage({
      id: 'm1',
      message: { id: 'm1', role: 'user', text: 'hi' },
    })
    const second = writer.appendMessage({
      id: 'm2',
      message: { id: 'm2', role: 'assistant', text: 'hello' },
    })
    expect(first.status).toBe('appended')
    expect(first.record.sequence).toBe(1)
    expect(first.record.content.contentHash).toBe(
      hashMessageContent({ id: 'm1', role: 'user', text: 'hi' })
    )
    expect(second.record.sequence).toBe(2)
    writer.close()

    const summary = reader()
      .listThreads()
      .find((entry) => entry.threadID === THREAD)
    expect(summary).toMatchObject({
      threadID: THREAD,
      revision: 2,
      lastSequence: 2,
      recordCount: 2,
      messageCount: 2,
      historyOperationCount: 0,
      segmentCount: 1,
      sealedSegmentCount: 0,
    })

    const snapshot = reader().read(THREAD)
    expect(snapshot.status).toBe('complete')
    expect(snapshot.current.map((entry) => entry.recordID)).toEqual(['m1', 'm2'])
    expect(snapshot.current.every((entry) => entry.state === 'resolved')).toBe(true)
    expect(snapshot.retainedMessages).toHaveLength(2)
    expect(snapshot.supersededMessages).toHaveLength(0)

    const reopened = openWriter()
    expect(reopened.snapshot().messages.map((message) => message.recordID)).toEqual(['m1', 'm2'])
    const appended = reopened.appendMessage({ id: 'm3', message: { id: 'm3', text: 'later' } })
    expect(appended.record.sequence).toBe(3)
    expect(reopened.snapshot().lastSequence).toBe(3)

    expect(statSync(threadPath(THREAD, '')).mode & 0o777).toBe(0o700)
    expect(statSync(threadPath(THREAD, 'segments')).mode & 0o777).toBe(0o700)
    expect(statSync(threadPath(THREAD, 'manifest.json')).mode & 0o777).toBe(0o600)
    const manifest = manifestOf()
    expect(statSync(threadPath(THREAD, manifest.segments[0].file)).mode & 0o777).toBe(0o600)
  })

  it('deduplicates identical replays and rejects conflicting ID reuse', () => {
    const writer = createWriter()
    const first = writer.appendMessage({ id: 'm1', message: { a: 1, b: 2 } })
    const replay = writer.appendMessage({ id: 'm1', message: { b: 2, a: 1 } })
    expect(replay.status).toBe('duplicate')
    expect(replay.record.sequence).toBe(first.record.sequence)
    expect(writer.snapshot().recordCount).toBe(1)

    expect(() => writer.appendMessage({ id: 'm1', message: { a: 1, b: 3 } })).toThrow(
      RecordConflictError
    )
    expect(writer.snapshot().recordCount).toBe(1)

    const op = writer.appendReplaceOperation({
      id: 'op1',
      baseRevision: 1,
      visible: ['m1'],
    })
    expect(op.status).toBe('appended')
    const opReplay = writer.appendReplaceOperation({
      id: 'op1',
      baseRevision: 1,
      visible: ['m1'],
    })
    expect(opReplay.status).toBe('duplicate')
    expect(opReplay.record.sequence).toBe(op.record.sequence)
    expect(() =>
      writer.appendReplaceOperation({ id: 'op1', baseRevision: 1, visible: [] })
    ).toThrow(RecordConflictError)
    expect(() => writer.appendMessage({ id: 'op1', message: { text: 'reuse' } })).toThrow(
      RecordConflictError
    )
    expect(() =>
      writer.appendReplaceOperation({ id: 'm1', baseRevision: 2, visible: ['m1'] })
    ).toThrow(RecordConflictError)
    expect(writer.snapshot().historyOperationCount).toBe(1)
  })

  it('folds replacements and undo, retains superseded messages, and rejects stale bases', () => {
    const writer = createWriter()
    writer.appendMessage({ id: 'm1', message: { text: 'one' } })
    writer.appendMessage({ id: 'm2', message: { text: 'two' } })
    writer.appendMessage({ id: 'm3', message: { text: 'three' } })

    writer.appendReplaceOperation({ id: 'replace-1', baseRevision: 3, visible: ['m1', 'm3'] })
    let snapshot = writer.snapshot()
    expect(snapshot.revision).toBe(4)
    expect(snapshot.current.map((entry) => entry.recordID)).toEqual(['m1', 'm3'])
    expect(snapshot.retainedMessages.map((message) => message.recordID)).toEqual(['m1', 'm3'])
    expect(snapshot.supersededMessages.map((message) => message.recordID)).toEqual(['m2'])
    expect(snapshot.messages).toHaveLength(3)

    try {
      writer.appendReplaceOperation({ id: 'stale-1', baseRevision: 3, visible: ['m1'] })
      throw new Error('expected stale base rejection')
    } catch (error) {
      expect(error).toBeInstanceOf(StaleBaseRevisionError)
      expect(error).toMatchObject({ baseRevision: 3, currentRevision: 4 })
    }
    expect(writer.snapshot().historyOperationCount).toBe(1)

    const undo = writer.appendUndoOperation({
      id: 'undo-1',
      baseRevision: 4,
      targetOperationID: 'replace-1',
    })
    expect(undo.status).toBe('appended')
    snapshot = writer.snapshot()
    expect(snapshot.revision).toBe(5)
    expect(snapshot.current.map((entry) => entry.recordID)).toEqual(['m1', 'm2', 'm3'])
    expect(snapshot.supersededMessages).toHaveLength(0)
    expect(snapshot.operations[1]).toMatchObject({
      recordID: 'undo-1',
      operation: 'undo',
      targetOperationID: 'replace-1',
      unresolvedRefs: [],
    })

    writer.appendMessage({ id: 'm4', message: { text: 'four' } })
    writer.appendReplaceOperation({ id: 'replace-2', baseRevision: 6, visible: ['m1', 'm4'] })
    writer.appendMessage({ id: 'm5', message: { text: 'five' } })
    writer.appendUndoOperation({ id: 'undo-2', baseRevision: 8, targetOperationID: 'replace-2' })
    snapshot = writer.snapshot()
    expect(snapshot.current.map((entry) => entry.recordID)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5'])
    expect(snapshot.revision).toBe(9)
  })

  it('surfaces unresolved references and resolves them when the message arrives later', () => {
    const writer = createWriter()
    writer.appendMessage({ id: 'm1', message: { text: 'one' } })
    writer.appendMessage({ id: 'm2', message: { text: 'two' } })
    writer.appendReplaceOperation({
      id: 'op-missing',
      baseRevision: 2,
      visible: ['m1', 'missing-message', 'm2'],
    })
    let snapshot = writer.snapshot()
    expect(snapshot.status).toBe('incomplete')
    expect(snapshot.unresolvedRefs).toEqual(['missing-message'])
    expect(snapshot.current.map((entry) => entry.state)).toEqual([
      'resolved',
      'unresolved',
      'resolved',
    ])
    expect(snapshot.operations[0].unresolvedRefs).toEqual(['missing-message'])

    writer.appendMessage({ id: 'missing-message', message: { text: 'arrived' } })
    snapshot = writer.snapshot()
    expect(snapshot.status).toBe('complete')
    expect(snapshot.unresolvedRefs).toEqual([])
    expect(snapshot.current.map((entry) => entry.recordID)).toEqual(['m1', 'missing-message', 'm2'])
    expect(snapshot.current[1]).toMatchObject({ state: 'resolved', recordID: 'missing-message' })
  })

  it('keeps historical unresolved references visible when later operations replace the view', () => {
    const writer = createWriter()
    writer.appendMessage({ id: 'm1', message: { text: 'one' } })
    writer.appendReplaceOperation({
      id: 'op-ghost',
      baseRevision: 1,
      visible: ['m1', 'ghost'],
    })
    writer.appendReplaceOperation({ id: 'op-hide', baseRevision: 2, visible: ['m1'] })
    const snapshot = writer.snapshot()
    expect(snapshot.current.map((entry) => entry.recordID)).toEqual(['m1'])
    expect(snapshot.status).toBe('incomplete')
    expect(snapshot.unresolvedRefs).toEqual(['ghost'])
  })

  it('seals active segments with gzip and appends to a new plain segment without touching sealed data', () => {
    const writer = createWriter()
    writer.appendMessage({ id: 'm1', message: { text: 'one' } })
    writer.appendMessage({ id: 'm2', message: { text: 'two' } })
    const plainPath = threadPath(THREAD, 'segments/seg-000001.ndjson')
    expect(existsSync(plainPath)).toBe(true)

    const seal = writer.sealActiveSegment()
    expect(seal).not.toBeNull()
    if (!seal) return
    expect(seal.sealed.sealed).toBe(true)
    expect(seal.sealed.compression).toBe('gzip')
    expect(seal.sealed.file).toBe('segments/seg-000001.ndjson.gz')
    expect(seal.nextSegmentNumber).toBe(2)
    expect(existsSync(plainPath)).toBe(false)
    const sealedPath = threadPath(THREAD, seal.sealed.file)
    expect(existsSync(sealedPath)).toBe(true)
    const sealedBytes = readFileSync(sealedPath)
    const sealedMtime = statSync(sealedPath).mtimeMs

    expect(writer.sealActiveSegment()).toBeNull()
    writer.appendMessage({ id: 'm3', message: { text: 'three' } })
    expect(existsSync(threadPath(THREAD, 'segments/seg-000002.ndjson'))).toBe(true)
    expect(readFileSync(sealedPath).equals(sealedBytes)).toBe(true)
    expect(statSync(sealedPath).mtimeMs).toBe(sealedMtime)
    writer.close()

    const snapshot = reader().read(THREAD)
    expect(snapshot.current.map((entry) => entry.recordID)).toEqual(['m1', 'm2', 'm3'])
    expect(snapshot.segments.map((segment) => segment.compression)).toEqual(['gzip', 'none'])
    expect(snapshot.messages[0].message).toEqual({ text: 'one' })
    expect(
      reader()
        .readRecords(THREAD)
        .map((record) => record.sequence)
    ).toEqual([1, 2, 3])
  })

  it('rolls segments by record count and byte size and reads them transparently', () => {
    const countWriter = createWriter('count-thread', { maxSegmentRecords: 2 })
    for (let index = 1; index <= 5; index += 1) {
      countWriter.appendMessage({ id: `m${index}`, message: { index } })
    }
    countWriter.close()
    const countSnapshot = reader().read('count-thread')
    expect(countSnapshot.current.map((entry) => entry.recordID)).toEqual([
      'm1',
      'm2',
      'm3',
      'm4',
      'm5',
    ])
    expect(countSnapshot.segments.map((segment) => [segment.sealed, segment.recordCount])).toEqual([
      [true, 2],
      [true, 2],
      [false, 1],
    ])

    const byteWriter = createWriter('byte-thread', { maxSegmentBytes: 1 })
    for (let index = 1; index <= 3; index += 1) {
      byteWriter.appendMessage({ id: `b${index}`, message: { index } })
    }
    byteWriter.close()
    const byteSnapshot = reader().read('byte-thread')
    expect(byteSnapshot.messages.map((message) => message.recordID)).toEqual(['b1', 'b2', 'b3'])
    expect(byteSnapshot.segments.map((segment) => segment.recordCount)).toEqual([1, 1, 1])
    expect(byteSnapshot.segments.map((segment) => segment.sealed)).toEqual([true, true, false])
  })

  it('detects tampered records while manifest listing does not need to replay segments', () => {
    const writer = createWriter()
    writer.appendMessage({ id: 'm1', message: { text: 'alpha' } })
    writer.appendMessage({ id: 'm2', message: { text: 'bravo' } })
    writer.close()

    const other = createWriter('thread-2')
    other.appendMessage({ id: 'x1', message: { text: 'safe' } })
    other.close()

    const manifest = manifestOf()
    const activePath = threadPath(THREAD, manifest.segments[0].file)
    const contents = readFileSync(activePath, 'utf8')
    writeFileSync(activePath, contents.replace('"alpha"', '"omega"'))

    expect(
      reader()
        .listThreads()
        .map((entry) => entry.threadID)
        .sort()
    ).toEqual(['thread-1', 'thread-2'])
    expect(() => reader().read(THREAD)).toThrow(TranscriptIntegrityError)
    expect(() => openWriter()).toThrow(TranscriptIntegrityError)
    expect(reader().read('thread-2').messages).toHaveLength(1)
  })

  it('rejects concurrent writers for the same thread and reclaims a dead-process lock', () => {
    const first = createWriter()
    first.appendMessage({ id: 'm1', message: { text: 'one' } })
    expect(() => TranscriptLogWriter.open({ rootDir: root, threadID: THREAD })).toThrow(
      TranscriptLockedError
    )
    const secondThread = createWriter('thread-2')
    secondThread.appendMessage({ id: 't2-m1', message: { text: 'parallel' } })

    expect(() => TranscriptLogWriter.create({ rootDir: root, threadID: THREAD })).toThrow(
      ThreadExistsError
    )
    first.close()
    secondThread.close()

    writeFileSync(
      threadPath(THREAD, 'writer.lock'),
      `${JSON.stringify({ pid: 2147483647, token: 'dead', createdAt: 1 })}\n`
    )
    const reopened = openWriter()
    expect(reopened.snapshot().messages).toHaveLength(1)
    reopened.close()
  })

  it('ignores a torn final record on read and repairs it before appending', () => {
    const writer = createWriter()
    writer.appendMessage({ id: 'm1', message: { text: 'one' } })
    writer.appendMessage({ id: 'm2', message: { text: 'two' } })
    writer.close()

    const manifest = manifestOf()
    const activePath = threadPath(THREAD, manifest.segments[0].file)
    const committed = readFileSync(activePath)
    appendFileSync(activePath, '{"version":1,"sequence":3,"kind":"message"')

    const readSnapshot = reader().read(THREAD)
    expect(readSnapshot.status).toBe('complete')
    expect(readSnapshot.current.map((entry) => entry.recordID)).toEqual(['m1', 'm2'])
    expect(readSnapshot.revision).toBe(2)
    expect(readFileSync(activePath).subarray(0, committed.length).equals(committed)).toBe(true)

    const repaired = openWriter()
    expect(readFileSync(activePath, 'utf8')).toBe(committed.toString('utf8'))
    repaired.appendMessage({ id: 'm3', message: { text: 'three' } })
    expect(repaired.snapshot().current.map((entry) => entry.recordID)).toEqual(['m1', 'm2', 'm3'])
    expect(reader().read(THREAD).status).toBe('complete')
  })

  it('rejects invalid inputs, missing threads, and writes after close', () => {
    expect(() => TranscriptLogWriter.open({ rootDir: root, threadID: 'missing' })).toThrow(
      ThreadNotFoundError
    )
    const writer = createWriter()
    expect(() => writer.appendMessage({ id: '   ', message: { text: 'bad' } })).toThrow(
      InvalidTranscriptInputError
    )
    expect(() => writer.appendMessage({ id: 'bad', message: { value: Number.NaN } })).toThrow(
      InvalidTranscriptInputError
    )
    expect(() =>
      writer.appendReplaceOperation({ id: 'op-dup', baseRevision: 0, visible: ['m1', 'm1'] })
    ).toThrow(InvalidTranscriptInputError)
    expect(() =>
      writer.appendUndoOperation({
        id: 'undo-missing',
        baseRevision: 0,
        targetOperationID: 'not-an-operation',
      })
    ).toThrow(InvalidTranscriptInputError)
    writer.close()
    expect(() => writer.appendMessage({ id: 'after-close', message: { text: 'no' } })).toThrow(
      TranscriptError
    )
  })
})
