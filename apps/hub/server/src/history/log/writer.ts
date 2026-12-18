import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { canonicalJson, hashCanonicalValue, normalizeJsonValue, sha256Hex } from './canonical.ts'
import {
  InvalidTranscriptInputError,
  RecordConflictError,
  StaleBaseRevisionError,
  ThreadExistsError,
  ThreadNotFoundError,
  TranscriptError,
  TranscriptIntegrityError,
} from './errors.ts'
import { buildSnapshot, foldVisibleRefsBefore } from './fold.ts'
import {
  appendLineDurable,
  acquireFileLock,
  createLineFileDurable,
  ensureDirectory,
  fileExists,
  fsyncDirectory,
  removeFile,
  truncateFileDurable,
  writeFileDurableAtomic,
  type FileLock,
} from './io.ts'
import {
  assertThreadID,
  segmentID,
  segmentRelativeFile,
  threadDirectory,
  threadLockPath,
  threadManifestPath,
  threadSegmentsDirectory,
  threadsDirectory,
  writeManifest,
} from './manifest.ts'
import {
  assertBaseRevision,
  assertRecordID,
  assertVisibleRefs,
  buildHistoryOperationRecord,
  buildMessageRecord,
  parseJsonlBuffer,
  serializeRecordLine,
} from './records.ts'
import {
  MANIFEST_FORMAT_VERSION,
  type AppendMessageInput,
  type AppendMessageResult,
  type AppendOperationResult,
  type AppendReplaceOperationInput,
  type AppendUndoOperationInput,
  type SegmentManifest,
  type SealResult,
  type StoredHistoryOperationContent,
  type StoredRecord,
  type ThreadManifest,
  type TranscriptLogOptions,
  type TranscriptSnapshot,
} from './types.ts'
import { recoverWriterState } from './writer-recovery.ts'

const DEFAULT_MAX_SEGMENT_RECORDS = 1000
const DEFAULT_MAX_SEGMENT_BYTES = 8 * 1024 * 1024
const DEFAULT_GZIP_LEVEL = 6

type NormalizedOptions = {
  rootDir: string
  maxSegmentRecords: number
  maxSegmentBytes: number
  gzipLevel: number
}

function normalizeOptions(input: TranscriptLogOptions): NormalizedOptions {
  if (typeof input.rootDir !== 'string' || input.rootDir.trim().length === 0) {
    throw new InvalidTranscriptInputError('rootDir must be a non-empty path')
  }
  const maxSegmentRecords = input.maxSegmentRecords ?? DEFAULT_MAX_SEGMENT_RECORDS
  if (!Number.isInteger(maxSegmentRecords) || maxSegmentRecords < 1) {
    throw new InvalidTranscriptInputError('maxSegmentRecords must be a positive integer')
  }
  const maxSegmentBytes = input.maxSegmentBytes ?? DEFAULT_MAX_SEGMENT_BYTES
  if (!Number.isInteger(maxSegmentBytes) || maxSegmentBytes < 1) {
    throw new InvalidTranscriptInputError('maxSegmentBytes must be a positive integer')
  }
  const gzipLevel = input.gzipLevel ?? DEFAULT_GZIP_LEVEL
  if (!Number.isInteger(gzipLevel) || gzipLevel < 0 || gzipLevel > 9) {
    throw new InvalidTranscriptInputError('gzipLevel must be an integer between 0 and 9')
  }
  return { rootDir: input.rootDir, maxSegmentRecords, maxSegmentBytes, gzipLevel }
}

export class TranscriptLogWriter {
  readonly threadID: string
  readonly rootDir: string
  private readonly options: NormalizedOptions
  private readonly threadDir: string
  private readonly segmentsDir: string
  private readonly lock: FileLock
  private manifest: ThreadManifest
  private records: StoredRecord[]
  private closed = false

  private constructor(
    threadID: string,
    options: NormalizedOptions,
    lock: FileLock,
    manifest: ThreadManifest,
    records: StoredRecord[]
  ) {
    this.threadID = threadID
    this.rootDir = options.rootDir
    this.options = options
    this.threadDir = threadDirectory(options.rootDir, threadID)
    this.segmentsDir = threadSegmentsDirectory(options.rootDir, threadID)
    this.lock = lock
    this.manifest = manifest
    this.records = records
  }

  static create(input: TranscriptLogOptions & { threadID: string }): TranscriptLogWriter {
    const threadID = assertThreadID(input.threadID)
    const options = normalizeOptions(input)
    const manifestPath = threadManifestPath(options.rootDir, threadID)
    ensureDirectory(threadsDirectory(options.rootDir))
    const threadDir = threadDirectory(options.rootDir, threadID)
    if (fileExists(manifestPath)) throw new ThreadExistsError(threadID)
    ensureDirectory(threadDir)
    const lock = acquireFileLock(threadLockPath(options.rootDir, threadID), threadID)
    try {
      if (fileExists(manifestPath)) throw new ThreadExistsError(threadID)
      ensureDirectory(threadSegmentsDirectory(options.rootDir, threadID))
      const now = Date.now()
      const manifest: ThreadManifest = {
        version: MANIFEST_FORMAT_VERSION,
        threadID,
        createdAt: now,
        updatedAt: now,
        revision: 0,
        lastSequence: 0,
        recordCount: 0,
        messageCount: 0,
        historyOperationCount: 0,
        segments: [],
      }
      writeManifest(options.rootDir, manifest)
      return new TranscriptLogWriter(threadID, options, lock, manifest, [])
    } catch (error) {
      lock.release()
      throw error
    }
  }

  static open(input: TranscriptLogOptions & { threadID: string }): TranscriptLogWriter {
    const threadID = assertThreadID(input.threadID)
    const options = normalizeOptions(input)
    const threadDir = threadDirectory(options.rootDir, threadID)
    const manifestPath = threadManifestPath(options.rootDir, threadID)
    const segmentsDir = threadSegmentsDirectory(options.rootDir, threadID)
    if (!fileExists(threadDir) || (!fileExists(manifestPath) && !fileExists(segmentsDir))) {
      throw new ThreadNotFoundError(threadID)
    }
    const lock = acquireFileLock(threadLockPath(options.rootDir, threadID), threadID)
    try {
      ensureDirectory(segmentsDir)
      const recovered = recoverWriterState(options.rootDir, threadID)
      if (recovered.dirty) writeManifest(options.rootDir, recovered.manifest)
      return new TranscriptLogWriter(threadID, options, lock, recovered.manifest, recovered.records)
    } catch (error) {
      lock.release()
      throw error
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.lock.release()
  }

  appendMessage(input: AppendMessageInput): AppendMessageResult {
    this.assertOpen()
    const id = assertRecordID(input.id, 'message id')
    const message = normalizeJsonValue(input.message, 'message')
    const contentHash = hashCanonicalValue(message)
    const existing = this.findRecord(id)
    if (existing) {
      if (existing.kind !== 'message') {
        throw new RecordConflictError(id, 'ID belongs to a history operation')
      }
      const identical =
        existing.content.contentHash === contentHash &&
        canonicalJson(existing.content.message) === canonicalJson(message)
      if (!identical) {
        throw new RecordConflictError(id, 'message content differs')
      }
      return { status: 'duplicate', record: existing }
    }
    const record = buildMessageRecord({
      sequence: this.manifest.lastSequence + 1,
      id,
      recordedAt: Date.now(),
      message,
    })
    this.appendRecord(record)
    return { status: 'appended', record }
  }

  appendReplaceOperation(input: AppendReplaceOperationInput): AppendOperationResult {
    this.assertOpen()
    const id = assertRecordID(input.id, 'operation id')
    const baseRevision = assertBaseRevision(input.baseRevision)
    const visible = assertVisibleRefs(input.visible)
    const existing = this.findRecord(id)
    if (existing) {
      if (
        existing.kind !== 'history-op' ||
        existing.content.operation !== 'replace' ||
        existing.content.baseRevision !== baseRevision ||
        existing.content.visible.length !== visible.length ||
        existing.content.visible.some((ref, index) => ref !== visible[index])
      ) {
        throw new RecordConflictError(id, 'history operation content differs')
      }
      return { status: 'duplicate', record: existing }
    }
    this.assertCurrentRevision(baseRevision)
    for (const ref of visible) {
      const target = this.findRecord(ref)
      if (target && target.kind !== 'message') {
        throw new InvalidTranscriptInputError(
          `History operation visible reference ${ref} is not a message record`
        )
      }
    }
    const content: StoredHistoryOperationContent = {
      operation: 'replace',
      baseRevision,
      visible,
    }
    const record = buildHistoryOperationRecord({
      sequence: this.manifest.lastSequence + 1,
      id,
      recordedAt: Date.now(),
      content,
    })
    this.appendRecord(record)
    return { status: 'appended', record }
  }

  appendUndoOperation(input: AppendUndoOperationInput): AppendOperationResult {
    this.assertOpen()
    const id = assertRecordID(input.id, 'operation id')
    const baseRevision = assertBaseRevision(input.baseRevision)
    const targetID = assertRecordID(input.targetOperationID, 'targetOperationID')
    const existing = this.findRecord(id)
    if (existing) {
      if (
        existing.kind === 'history-op' &&
        existing.content.operation === 'undo' &&
        existing.content.baseRevision === baseRevision &&
        existing.content.targetOperationID === targetID
      ) {
        return { status: 'duplicate', record: existing }
      }
      throw new RecordConflictError(id, 'history operation content differs')
    }
    this.assertCurrentRevision(baseRevision)
    const target = this.findRecord(targetID)
    if (!target || target.kind !== 'history-op') {
      throw new InvalidTranscriptInputError(
        `Undo target ${targetID} is not a history operation in this thread`
      )
    }
    const visible = foldVisibleRefsBefore(this.records, target.sequence)
    for (const record of this.records) {
      if (
        record.kind === 'message' &&
        record.sequence > target.sequence &&
        !visible.includes(record.id)
      ) {
        visible.push(record.id)
      }
    }
    const content: StoredHistoryOperationContent = {
      operation: 'undo',
      baseRevision,
      visible,
      targetOperationID: targetID,
    }
    const record = buildHistoryOperationRecord({
      sequence: this.manifest.lastSequence + 1,
      id,
      recordedAt: Date.now(),
      content,
    })
    this.appendRecord(record)
    return { status: 'appended', record }
  }

  sealActiveSegment(): SealResult | null {
    this.assertOpen()
    const active = this.findActiveSegment()
    if (!active || active.recordCount === 0) return null
    const plainPath = join(this.threadDir, active.file)
    const bytes = readFileSync(plainPath)
    const parsed = parseJsonlBuffer(bytes, {
      allowTornFinal: false,
      context: `segment ${active.id}`,
    })
    if (
      parsed.records.length !== active.recordCount ||
      parsed.records[0]?.sequence !== active.firstSequence ||
      parsed.records[parsed.records.length - 1]?.sequence !== active.lastSequence
    ) {
      throw new TranscriptIntegrityError(`Active segment ${active.id} does not match manifest`)
    }
    const gz = gzipSync(bytes, { level: this.options.gzipLevel })
    const sealedFile = segmentRelativeFile(active.number, true)
    const sealedPath = join(this.threadDir, sealedFile)
    writeFileDurableAtomic(sealedPath, gz)
    const sealedAt = Date.now()
    const sealedSegment: SegmentManifest = {
      ...active,
      file: sealedFile,
      sealed: true,
      compression: 'gzip',
      bytes: gz.length,
      uncompressedBytes: bytes.length,
      checksum: sha256Hex(bytes),
      sealedAt,
    }
    const nextManifest: ThreadManifest = {
      ...this.manifest,
      updatedAt: sealedAt,
      segments: this.manifest.segments.map((segment) =>
        segment.number === active.number ? sealedSegment : segment
      ),
    }
    writeManifest(this.rootDir, nextManifest)
    this.manifest = nextManifest
    try {
      removeFile(plainPath)
      fsyncDirectory(this.segmentsDir)
    } catch {
      // A crashed seal may leave the old plain file behind; manifests make it ignorable.
    }
    return { sealed: sealedSegment, nextSegmentNumber: this.nextSegmentNumber() }
  }

  snapshot(): TranscriptSnapshot {
    this.assertOpen()
    return buildSnapshot({
      threadID: this.threadID,
      records: this.records,
      segments: this.manifest.segments,
    })
  }

  private assertOpen(): void {
    if (this.closed) throw new TranscriptError('Transcript writer is closed')
  }

  private findRecord(id: string): StoredRecord | undefined {
    return this.records.find((record) => record.id === id)
  }

  private assertCurrentRevision(baseRevision: number): void {
    if (baseRevision !== this.manifest.revision) {
      throw new StaleBaseRevisionError(baseRevision, this.manifest.revision)
    }
  }

  private findActiveSegment(): SegmentManifest | undefined {
    const segment = this.manifest.segments[this.manifest.segments.length - 1]
    return segment && !segment.sealed ? segment : undefined
  }

  private nextSegmentNumber(): number {
    const numbers = this.manifest.segments.map((segment) => segment.number)
    return numbers.length === 0 ? 1 : Math.max(...numbers) + 1
  }

  private appendRecord(record: StoredRecord): void {
    const line = serializeRecordLine(record)
    const lineBytes = Buffer.byteLength(line, 'utf8') + 1
    let active = this.findActiveSegment()
    if (
      active &&
      active.recordCount > 0 &&
      (active.recordCount >= this.options.maxSegmentRecords ||
        active.bytes + lineBytes > this.options.maxSegmentBytes)
    ) {
      this.sealActiveSegment()
      active = this.findActiveSegment()
    }
    const now = Date.now()
    if (!active) {
      const number = this.nextSegmentNumber()
      const file = segmentRelativeFile(number, false)
      const path = join(this.threadDir, file)
      ensureDirectory(this.segmentsDir)
      const written = createLineFileDurable(path, line)
      active = {
        id: segmentID(number),
        number,
        file,
        sealed: false,
        compression: 'none',
        recordCount: 1,
        firstSequence: record.sequence,
        lastSequence: record.sequence,
        bytes: written,
        uncompressedBytes: written,
        checksum: null,
        createdAt: now,
        sealedAt: null,
      }
      this.manifest.segments.push(active)
    } else {
      const path = join(this.threadDir, active.file)
      const previousBytes = active.bytes
      let written: number
      try {
        written = appendLineDurable(path, line)
      } catch (error) {
        try {
          if (fileExists(path) && statSync(path).size > previousBytes) {
            truncateFileDurable(path, previousBytes)
          }
        } catch {
          // Preserve the original write error; recovery truncates torn tails on reopen.
        }
        throw error
      }
      active.recordCount += 1
      active.firstSequence ??= record.sequence
      active.lastSequence = record.sequence
      active.bytes = previousBytes + written
      active.uncompressedBytes = active.bytes
    }
    this.records.push(record)
    this.manifest.revision = record.sequence
    this.manifest.lastSequence = record.sequence
    this.manifest.recordCount += 1
    if (record.kind === 'message') this.manifest.messageCount += 1
    else this.manifest.historyOperationCount += 1
    this.manifest.updatedAt = now
    writeManifest(this.rootDir, this.manifest)
  }
}
