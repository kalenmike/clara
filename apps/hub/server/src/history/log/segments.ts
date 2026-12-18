import { readdirSync, readFileSync, statSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { sha256Hex } from './canonical.ts'
import { TranscriptIntegrityError } from './errors.ts'
import { segmentNumberFromFile } from './manifest.ts'
import { parseJsonlBuffer, validateCombinedRecords } from './records.ts'
import type { SegmentManifest, StoredRecord } from './types.ts'

export type SegmentFilePair = {
  number: number
  plainFile?: string
  gzipFile?: string
}

export function scanSegmentFiles(segmentsDir: string): Map<number, SegmentFilePair> {
  const result = new Map<number, SegmentFilePair>()
  let entries: string[]
  try {
    entries = readdirSync(segmentsDir)
  } catch {
    return result
  }
  for (const entry of entries) {
    const number = segmentNumberFromFile(entry)
    if (number === undefined) continue
    const pair = result.get(number) ?? { number }
    if (entry.endsWith('.gz')) pair.gzipFile = entry
    else pair.plainFile = entry
    result.set(number, pair)
  }
  return result
}

export type ActiveSegmentRead = {
  records: StoredRecord[]
  bytes: Buffer
  validBytes: number
  tornBytes: number
}

export function readPlainSegmentFile(
  path: string,
  context: string,
  allowTornFinal: boolean
): ActiveSegmentRead {
  const bytes = readFileSync(path)
  const parsed = parseJsonlBuffer(bytes, { allowTornFinal, context })
  return {
    records: parsed.records,
    bytes,
    validBytes: parsed.validBytes,
    tornBytes: parsed.tornBytes,
  }
}

export function readSealedSegmentFile(
  path: string,
  segment: SegmentManifest
): { records: StoredRecord[]; uncompressed: Buffer } {
  const stored = readFileSync(path)
  let uncompressed: Buffer
  try {
    uncompressed = gunzipSync(stored)
  } catch {
    throw new TranscriptIntegrityError(`Sealed segment ${segment.id} could not be decompressed`)
  }
  if (segment.checksum !== null && segment.checksum !== sha256Hex(uncompressed)) {
    throw new TranscriptIntegrityError(`Sealed segment ${segment.id} checksum mismatch`)
  }
  if (uncompressed.length !== segment.uncompressedBytes) {
    throw new TranscriptIntegrityError(`Sealed segment ${segment.id} size does not match manifest`)
  }
  const parsed = parseJsonlBuffer(uncompressed, {
    allowTornFinal: false,
    context: `segment ${segment.id}`,
  })
  if (parsed.records.length !== segment.recordCount) {
    throw new TranscriptIntegrityError(`Sealed segment ${segment.id} record count mismatch`)
  }
  if (
    parsed.records[0]?.sequence !== segment.firstSequence ||
    parsed.records[parsed.records.length - 1]?.sequence !== segment.lastSequence
  ) {
    throw new TranscriptIntegrityError(`Sealed segment ${segment.id} sequence bounds mismatch`)
  }
  return { records: parsed.records, uncompressed }
}

export function syntheticActiveSegment(
  number: number,
  path: string,
  records: StoredRecord[],
  bytes: number
): SegmentManifest {
  let createdAt = Date.now()
  try {
    createdAt = Math.floor(statSync(path).mtimeMs)
  } catch {
    // The file is already read; the metadata timestamp is only informational.
  }
  return {
    id: `seg-${String(number).padStart(6, '0')}`,
    number,
    file: `segments/seg-${String(number).padStart(6, '0')}.ndjson`,
    sealed: false,
    compression: 'none',
    recordCount: records.length,
    firstSequence: records[0]?.sequence ?? null,
    lastSequence: records[records.length - 1]?.sequence ?? null,
    bytes,
    uncompressedBytes: bytes,
    checksum: null,
    createdAt,
    sealedAt: null,
  }
}

export function assertCombinedRecords(records: StoredRecord[], threadID: string): void {
  validateCombinedRecords(records, `transcript ${threadID}`)
}
