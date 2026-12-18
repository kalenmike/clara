import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { sha256Hex } from './canonical.ts'
import { ThreadNotFoundError, TranscriptIntegrityError } from './errors.ts'
import { fsyncDirectory, removeFile, truncateFileDurable } from './io.ts'
import {
  readManifest,
  segmentRelativeFile,
  threadDirectory,
  threadSegmentsDirectory,
} from './manifest.ts'
import {
  assertCombinedRecords,
  readPlainSegmentFile,
  readSealedSegmentFile,
  scanSegmentFiles,
  syntheticActiveSegment,
} from './segments.ts'
import { parseJsonlBuffer } from './records.ts'
import {
  MANIFEST_FORMAT_VERSION,
  type SegmentManifest,
  type StoredRecord,
  type ThreadManifest,
} from './types.ts'

type RecoveryResult = {
  manifest: ThreadManifest
  records: StoredRecord[]
  dirty: boolean
}

function removeTempFiles(directory: string): boolean {
  let changed = false
  let entries: string[]
  try {
    entries = readdirSync(directory)
  } catch {
    return false
  }
  for (const entry of entries) {
    if (!entry.endsWith('.tmp')) continue
    removeFile(join(directory, entry))
    changed = true
  }
  return changed
}

function rebuildCounts(
  manifest: ThreadManifest,
  segments: SegmentManifest[],
  records: StoredRecord[]
): ThreadManifest {
  const lastSequence = records[records.length - 1]?.sequence ?? 0
  const messageCount = records.filter((record) => record.kind === 'message').length
  return {
    ...manifest,
    revision: lastSequence,
    lastSequence,
    recordCount: records.length,
    messageCount,
    historyOperationCount: records.length - messageCount,
    segments,
  }
}

function reconstructFileSegment(
  segmentsDir: string,
  number: number,
  pair: { plainFile?: string; gzipFile?: string },
  records: StoredRecord[],
  removals: string[]
): SegmentManifest | undefined {
  if (pair.plainFile) {
    const path = join(segmentsDir, pair.plainFile)
    const read = readPlainSegmentFile(path, `segment ${pair.plainFile}`, true)
    if (read.tornBytes > 0) truncateFileDurable(path, read.validBytes)
    if (pair.gzipFile) removals.push(join(segmentsDir, pair.gzipFile))
    if (read.records.length === 0) {
      removals.push(path)
      return undefined
    }
    records.push(...read.records)
    return syntheticActiveSegment(number, path, read.records, read.validBytes)
  }
  if (!pair.gzipFile) return undefined
  const path = join(segmentsDir, pair.gzipFile)
  const stored = readFileSync(path)
  let uncompressed: Buffer
  try {
    uncompressed = gunzipSync(stored)
  } catch {
    throw new TranscriptIntegrityError(`Segment ${pair.gzipFile} could not be decompressed`)
  }
  const parsed = parseJsonlBuffer(uncompressed, {
    allowTornFinal: false,
    context: `segment ${pair.gzipFile}`,
  })
  if (parsed.records.length === 0) {
    removals.push(path)
    return undefined
  }
  const metadata = fileTimes(path)
  records.push(...parsed.records)
  return {
    id: `seg-${String(number).padStart(6, '0')}`,
    number,
    file: segmentRelativeFile(number, true),
    sealed: true,
    compression: 'gzip',
    recordCount: parsed.records.length,
    firstSequence: parsed.records[0]?.sequence ?? null,
    lastSequence: parsed.records[parsed.records.length - 1]?.sequence ?? null,
    bytes: stored.length,
    uncompressedBytes: uncompressed.length,
    checksum: sha256Hex(uncompressed),
    createdAt: metadata.createdAt,
    sealedAt: metadata.createdAt,
  }
}

function fileTimes(path: string): { createdAt: number } {
  try {
    return { createdAt: Math.floor(statSync(path).mtimeMs) }
  } catch {
    return { createdAt: Date.now() }
  }
}

function reconstructManifest(
  rootDir: string,
  threadID: string,
  files: ReturnType<typeof scanSegmentFiles>
): RecoveryResult {
  const segmentsDir = threadSegmentsDirectory(rootDir, threadID)
  const records: StoredRecord[] = []
  const removals: string[] = []
  const segments: SegmentManifest[] = []
  for (const pair of [...files.values()].sort((left, right) => left.number - right.number)) {
    const segment = reconstructFileSegment(segmentsDir, pair.number, pair, records, removals)
    if (segment) segments.push(segment)
  }
  for (const path of removals) removeFile(path)
  if (removals.length > 0) fsyncDirectory(segmentsDir)
  if (segments.length === 0) throw new ThreadNotFoundError(threadID)
  assertCombinedRecords(records, threadID)
  const now = Date.now()
  const createdAt = Math.min(...segments.map((segment) => segment.createdAt), now)
  const manifest: ThreadManifest = rebuildCounts(
    {
      version: MANIFEST_FORMAT_VERSION,
      threadID,
      createdAt,
      updatedAt: now,
      revision: 0,
      lastSequence: 0,
      recordCount: 0,
      messageCount: 0,
      historyOperationCount: 0,
      segments: [],
    },
    segments,
    records
  )
  return { manifest, records, dirty: true }
}

function reconcileSegment(
  threadDir: string,
  segmentsDir: string,
  segment: SegmentManifest,
  pair: { plainFile?: string; gzipFile?: string } | undefined,
  records: StoredRecord[],
  removals: string[]
): { segment: SegmentManifest; changed: boolean } {
  if (segment.sealed) {
    if (!pair?.gzipFile) {
      throw new TranscriptIntegrityError(`Sealed segment ${segment.id} is missing its file`)
    }
    const path = join(threadDir, segment.file)
    const read = readSealedSegmentFile(path, segment)
    records.push(...read.records)
    if (pair.plainFile) removals.push(join(segmentsDir, pair.plainFile))
    return { segment, changed: false }
  }
  if (!pair?.plainFile || segment.compression !== 'none') {
    throw new TranscriptIntegrityError(`Active segment ${segment.id} is missing its plain file`)
  }
  const path = join(threadDir, segment.file)
  const read = readPlainSegmentFile(path, `segment ${segment.id}`, true)
  if (read.tornBytes > 0) truncateFileDurable(path, read.validBytes)
  records.push(...read.records)
  if (pair.gzipFile) removals.push(join(segmentsDir, pair.gzipFile))
  const updated: SegmentManifest = {
    ...segment,
    recordCount: read.records.length,
    firstSequence: read.records[0]?.sequence ?? null,
    lastSequence: read.records[read.records.length - 1]?.sequence ?? null,
    bytes: read.validBytes,
    uncompressedBytes: read.validBytes,
  }
  return { segment: updated, changed: JSON.stringify(updated) !== JSON.stringify(segment) }
}

function reconcileManifest(
  rootDir: string,
  threadID: string,
  manifest: ThreadManifest,
  files: ReturnType<typeof scanSegmentFiles>
): RecoveryResult {
  const threadDir = threadDirectory(rootDir, threadID)
  const segmentsDir = threadSegmentsDirectory(rootDir, threadID)
  const records: StoredRecord[] = []
  const removals: string[] = []
  const segments: SegmentManifest[] = []
  let changed = false

  for (const segment of [...manifest.segments].sort((left, right) => left.number - right.number)) {
    const result = reconcileSegment(
      threadDir,
      segmentsDir,
      segment,
      files.get(segment.number),
      records,
      removals
    )
    segments.push(result.segment)
    if (result.changed) changed = true
  }

  const knownNumbers = new Set(manifest.segments.map((segment) => segment.number))
  for (const pair of [...files.values()].sort((left, right) => left.number - right.number)) {
    if (knownNumbers.has(pair.number)) continue
    if (pair.plainFile) {
      const path = join(segmentsDir, pair.plainFile)
      const read = readPlainSegmentFile(path, `segment ${pair.plainFile}`, true)
      if (read.tornBytes > 0) truncateFileDurable(path, read.validBytes)
      if (pair.gzipFile) removals.push(join(segmentsDir, pair.gzipFile))
      if (read.records.length === 0) {
        removals.push(path)
        continue
      }
      const segment = syntheticActiveSegment(pair.number, path, read.records, read.validBytes)
      segments.push(segment)
      records.push(...read.records)
      changed = true
    } else if (pair.gzipFile) {
      removals.push(join(segmentsDir, pair.gzipFile))
    }
  }

  for (const path of removals) removeFile(path)
  if (removals.length > 0) fsyncDirectory(segmentsDir)

  const sorted = segments.sort((left, right) => left.number - right.number)
  assertCombinedRecords(records, threadID)
  const rebuilt = rebuildCounts(manifest, sorted, records)
  if (JSON.stringify(rebuilt) !== JSON.stringify(manifest)) changed = true
  if (!changed) return { manifest, records, dirty: false }
  return { manifest: { ...rebuilt, updatedAt: Date.now() }, records, dirty: true }
}

export function recoverWriterState(rootDir: string, threadID: string): RecoveryResult {
  const threadDir = threadDirectory(rootDir, threadID)
  const segmentsDir = threadSegmentsDirectory(rootDir, threadID)
  const segmentsTempChanged = removeTempFiles(segmentsDir)
  const threadTempChanged = removeTempFiles(threadDir)
  if (segmentsTempChanged) fsyncDirectory(segmentsDir)
  if (threadTempChanged) fsyncDirectory(threadDir)
  const files = scanSegmentFiles(segmentsDir)
  const manifest = readManifest(rootDir, threadID)
  if (!manifest) return reconstructManifest(rootDir, threadID, files)
  return reconcileManifest(rootDir, threadID, manifest, files)
}
