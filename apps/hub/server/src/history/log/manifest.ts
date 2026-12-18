import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { InvalidTranscriptInputError, TranscriptIntegrityError } from './errors.ts'
import { fileExists, writeFileDurableAtomic } from './io.ts'
import {
  MANIFEST_FORMAT_VERSION,
  type SegmentManifest,
  type ThreadManifest,
  type ThreadSummary,
} from './types.ts'

const THREAD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const SEGMENT_FILE_PATTERN = /^segments\/seg-(\d{6})\.ndjson(\.gz)?$/

export function assertThreadID(threadID: string): string {
  if (
    typeof threadID !== 'string' ||
    threadID.length === 0 ||
    threadID.length > 200 ||
    threadID === '.' ||
    threadID === '..' ||
    !THREAD_ID_PATTERN.test(threadID)
  ) {
    throw new InvalidTranscriptInputError(`Invalid transcript thread ID: ${String(threadID)}`)
  }
  return threadID
}

export function threadsDirectory(rootDir: string): string {
  return join(rootDir, 'threads')
}

export function threadDirectory(rootDir: string, threadID: string): string {
  return join(threadsDirectory(rootDir), assertThreadID(threadID))
}

export function threadManifestPath(rootDir: string, threadID: string): string {
  return join(threadDirectory(rootDir, threadID), 'manifest.json')
}

export function threadSegmentsDirectory(rootDir: string, threadID: string): string {
  return join(threadDirectory(rootDir, threadID), 'segments')
}

export function threadLockPath(rootDir: string, threadID: string): string {
  return join(threadDirectory(rootDir, threadID), 'writer.lock')
}

export function segmentID(number: number): string {
  return `seg-${String(number).padStart(6, '0')}`
}

export function segmentRelativeFile(number: number, compressed: boolean): string {
  return `segments/${segmentID(number)}.ndjson${compressed ? '.gz' : ''}`
}

export function segmentNumberFromFile(file: string): number | undefined {
  const match = /^seg-(\d+)\.ndjson(?:\.gz)?$/.exec(file)
  if (!match) return undefined
  return Number.parseInt(match[1], 10)
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseSegmentManifest(raw: unknown, context: string): SegmentManifest {
  if (!isObject(raw)) throw new TranscriptIntegrityError(`${context}: segment is not an object`)
  const {
    id,
    number,
    file,
    sealed,
    compression,
    recordCount,
    firstSequence,
    lastSequence,
    bytes,
    uncompressedBytes,
    checksum,
    createdAt,
    sealedAt,
  } = raw
  if (typeof id !== 'string' || typeof number !== 'number' || !Number.isInteger(number)) {
    throw new TranscriptIntegrityError(`${context}: invalid segment identity`)
  }
  if (typeof file !== 'string' || !SEGMENT_FILE_PATTERN.test(file)) {
    throw new TranscriptIntegrityError(`${context}: invalid segment file path`)
  }
  const parsedNumber = SEGMENT_FILE_PATTERN.exec(file)?.[1]
  if (Number.parseInt(parsedNumber ?? '', 10) !== number) {
    throw new TranscriptIntegrityError(`${context}: segment file does not match segment number`)
  }
  if (typeof sealed !== 'boolean' || (compression !== 'none' && compression !== 'gzip')) {
    throw new TranscriptIntegrityError(`${context}: invalid segment sealing metadata`)
  }
  const compressedFile = file.endsWith('.gz')
  if (sealed !== compressedFile || sealed !== (compression === 'gzip')) {
    throw new TranscriptIntegrityError(`${context}: inconsistent segment sealing metadata`)
  }
  if (!Number.isInteger(recordCount) || (recordCount as number) < 0) {
    throw new TranscriptIntegrityError(`${context}: invalid segment record count`)
  }
  if (
    typeof bytes !== 'number' ||
    !Number.isInteger(bytes) ||
    bytes < 0 ||
    typeof uncompressedBytes !== 'number' ||
    !Number.isInteger(uncompressedBytes) ||
    uncompressedBytes < 0
  ) {
    throw new TranscriptIntegrityError(`${context}: invalid segment byte counts`)
  }
  const validBoundary = (value: unknown): boolean =>
    value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 1)
  if (!validBoundary(firstSequence) || !validBoundary(lastSequence)) {
    throw new TranscriptIntegrityError(`${context}: invalid segment sequence bounds`)
  }
  if (checksum !== null && typeof checksum !== 'string') {
    throw new TranscriptIntegrityError(`${context}: invalid segment checksum`)
  }
  if (
    typeof createdAt !== 'number' ||
    !Number.isInteger(createdAt) ||
    (sealedAt !== null && (typeof sealedAt !== 'number' || !Number.isInteger(sealedAt)))
  ) {
    throw new TranscriptIntegrityError(`${context}: invalid segment timestamps`)
  }
  return {
    id,
    number,
    file,
    sealed,
    compression,
    recordCount: recordCount as number,
    firstSequence: firstSequence as number | null,
    lastSequence: lastSequence as number | null,
    bytes: bytes as number,
    uncompressedBytes: uncompressedBytes as number,
    checksum: checksum as string | null,
    createdAt: createdAt as number,
    sealedAt: sealedAt as number | null,
  }
}

function parseManifest(raw: unknown, expectedThreadID: string): ThreadManifest {
  if (!isObject(raw)) throw new TranscriptIntegrityError('Manifest is not an object')
  if (raw.version !== MANIFEST_FORMAT_VERSION) {
    throw new TranscriptIntegrityError('Unsupported transcript manifest version')
  }
  if (raw.threadID !== expectedThreadID) {
    throw new TranscriptIntegrityError('Manifest thread ID mismatch')
  }
  const numericFields = [
    'createdAt',
    'updatedAt',
    'revision',
    'lastSequence',
    'recordCount',
    'messageCount',
    'historyOperationCount',
  ] as const
  for (const field of numericFields) {
    const value = raw[field]
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      throw new TranscriptIntegrityError(`Manifest field ${field} is invalid`)
    }
  }
  if (!Array.isArray(raw.segments)) {
    throw new TranscriptIntegrityError('Manifest segments is invalid')
  }
  const segments = raw.segments.map((entry, index) =>
    parseSegmentManifest(entry, `Manifest segment ${index + 1}`)
  )
  return {
    version: MANIFEST_FORMAT_VERSION,
    threadID: expectedThreadID,
    createdAt: raw.createdAt as number,
    updatedAt: raw.updatedAt as number,
    revision: raw.revision as number,
    lastSequence: raw.lastSequence as number,
    recordCount: raw.recordCount as number,
    messageCount: raw.messageCount as number,
    historyOperationCount: raw.historyOperationCount as number,
    segments,
  }
}

export function readManifest(rootDir: string, threadID: string): ThreadManifest | undefined {
  const path = threadManifestPath(rootDir, threadID)
  if (!fileExists(path)) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown
  } catch {
    throw new TranscriptIntegrityError(`Manifest for ${threadID} is not valid JSON`)
  }
  return parseManifest(parsed, threadID)
}

export function writeManifest(rootDir: string, manifest: ThreadManifest): void {
  const path = threadManifestPath(rootDir, manifest.threadID)
  writeFileDurableAtomic(path, `${JSON.stringify(manifest, null, 2)}\n`)
}

function summarizeManifest(manifest: ThreadManifest): ThreadSummary {
  return {
    threadID: manifest.threadID,
    createdAt: manifest.createdAt,
    updatedAt: manifest.updatedAt,
    revision: manifest.revision,
    lastSequence: manifest.lastSequence,
    recordCount: manifest.recordCount,
    messageCount: manifest.messageCount,
    historyOperationCount: manifest.historyOperationCount,
    segmentCount: manifest.segments.length,
    sealedSegmentCount: manifest.segments.filter((segment) => segment.sealed).length,
  }
}

export function listThreadSummaries(rootDir: string): ThreadSummary[] {
  const directory = threadsDirectory(rootDir)
  let entries: string[]
  try {
    entries = readdirSync(directory)
  } catch {
    return []
  }
  const summaries: ThreadSummary[] = []
  for (const entry of entries.sort()) {
    if (!THREAD_ID_PATTERN.test(entry)) continue
    const manifest = readManifest(rootDir, entry)
    if (manifest) summaries.push(summarizeManifest(manifest))
  }
  return summaries.sort(
    (left, right) => right.updatedAt - left.updatedAt || left.threadID.localeCompare(right.threadID)
  )
}
