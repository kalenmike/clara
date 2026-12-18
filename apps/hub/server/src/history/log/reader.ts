import { join } from 'node:path'
import { ThreadNotFoundError, TranscriptIntegrityError } from './errors.ts'
import { buildSnapshot } from './fold.ts'
import { listThreadSummaries, readManifest } from './manifest.ts'
import {
  assertCombinedRecords,
  readPlainSegmentFile,
  readSealedSegmentFile,
  scanSegmentFiles,
  syntheticActiveSegment,
} from './segments.ts'
import type {
  SegmentManifest,
  StoredRecord,
  ThreadManifest,
  ThreadSummary,
  TranscriptSnapshot,
} from './types.ts'

function isEnoent(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  )
}

type ReadResult = {
  records: StoredRecord[]
  segments: SegmentManifest[]
}

function readFromManifest(rootDir: string, threadID: string, manifest: ThreadManifest): ReadResult {
  const threadDir = join(rootDir, 'threads', threadID)
  const segmentsDir = join(threadDir, 'segments')
  const records: StoredRecord[] = []
  const segments: SegmentManifest[] = []
  const files = scanSegmentFiles(segmentsDir)

  for (const segment of [...manifest.segments].sort((a, b) => a.number - b.number)) {
    const path = join(threadDir, segment.file)
    if (segment.sealed) {
      const read = readSealedSegmentFile(path, segment)
      records.push(...read.records)
      segments.push(segment)
    } else {
      const read = readPlainSegmentFile(path, `segment ${segment.id}`, true)
      records.push(...read.records)
      segments.push({
        ...segment,
        recordCount: read.records.length,
        firstSequence: read.records[0]?.sequence ?? null,
        lastSequence: read.records[read.records.length - 1]?.sequence ?? null,
        bytes: read.bytes.length,
        uncompressedBytes: read.bytes.length,
      })
    }
  }

  const knownNumbers = new Set(manifest.segments.map((segment) => segment.number))
  const unreferenced = [...files.values()]
    .filter((pair) => pair.plainFile !== undefined && !knownNumbers.has(pair.number))
    .sort((left, right) => left.number - right.number)
  for (const pair of unreferenced) {
    if (!pair.plainFile) continue
    const path = join(segmentsDir, pair.plainFile)
    const read = readPlainSegmentFile(path, `segment ${pair.plainFile}`, true)
    if (read.records.length === 0) continue
    records.push(...read.records)
    segments.push(syntheticActiveSegment(pair.number, path, read.records, read.bytes.length))
  }

  assertCombinedRecords(records, threadID)
  return { records, segments }
}

function readWithRetry(rootDir: string, threadID: string): ReadResult {
  let lastError: unknown
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const manifest = readManifest(rootDir, threadID)
    if (!manifest) throw new ThreadNotFoundError(threadID)
    try {
      return readFromManifest(rootDir, threadID, manifest)
    } catch (error) {
      if (!isEnoent(error)) throw error
      lastError = error
    }
  }
  throw new TranscriptIntegrityError(
    `Transcript ${threadID} references a segment file that could not be read: ${String(lastError)}`
  )
}

export class TranscriptLogReader {
  readonly rootDir: string

  constructor(rootDir: string) {
    this.rootDir = rootDir
  }

  listThreads(): ThreadSummary[] {
    return listThreadSummaries(this.rootDir)
  }

  readManifest(threadID: string): ThreadManifest | undefined {
    return readManifest(this.rootDir, threadID)
  }

  readRecords(threadID: string): StoredRecord[] {
    return readWithRetry(this.rootDir, threadID).records
  }

  read(threadID: string): TranscriptSnapshot {
    const result = readWithRetry(this.rootDir, threadID)
    return buildSnapshot({
      threadID,
      records: result.records,
      segments: result.segments,
    })
  }
}
