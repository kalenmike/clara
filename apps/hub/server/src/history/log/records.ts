import {
  canonicalJson,
  computeRecordChecksum,
  hashCanonicalValue,
  hashMessageContent,
  normalizeJsonValue,
} from './canonical.ts'
import { InvalidTranscriptInputError, TranscriptIntegrityError } from './errors.ts'
import {
  RECORD_FORMAT_VERSION,
  type JsonValue,
  type StoredHistoryOperationContent,
  type StoredHistoryOperationRecord,
  type StoredMessageContent,
  type StoredMessageRecord,
  type StoredRecord,
} from './types.ts'

const CHECKSUM_PATTERN = /^sha256:[0-9a-f]{64}$/

export function assertRecordID(value: unknown, label: string): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 1024 ||
    value.trim().length === 0 ||
    value.includes('\u0000')
  ) {
    throw new InvalidTranscriptInputError(`${label} must be a non-empty string without NUL bytes`)
  }
  return value
}

export function assertVisibleRefs(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new InvalidTranscriptInputError('visible must be an array of message record IDs')
  }
  const seen = new Set<string>()
  return value.map((entry, index) => {
    const ref = assertRecordID(entry, `visible[${index}]`)
    if (seen.has(ref)) {
      throw new InvalidTranscriptInputError(`visible contains duplicate reference: ${ref}`)
    }
    seen.add(ref)
    return ref
  })
}

export function assertBaseRevision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new InvalidTranscriptInputError('baseRevision must be a non-negative integer')
  }
  return value
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseMessageContent(raw: unknown, context: string): StoredMessageContent {
  if (!isObject(raw) || typeof raw.contentHash !== 'string') {
    throw new TranscriptIntegrityError(`${context}: invalid message content`)
  }
  if (!CHECKSUM_PATTERN.test(raw.contentHash)) {
    throw new TranscriptIntegrityError(`${context}: invalid message content hash`)
  }
  let message: JsonValue
  try {
    message = normalizeJsonValue(raw.message, 'message')
  } catch {
    throw new TranscriptIntegrityError(`${context}: stored message is not valid JSON`)
  }
  if (hashCanonicalValue(message) !== raw.contentHash) {
    throw new TranscriptIntegrityError(`${context}: message content hash mismatch`)
  }
  return { contentHash: raw.contentHash, message }
}

function parseHistoryOperationContent(
  raw: unknown,
  context: string
): StoredHistoryOperationContent {
  if (!isObject(raw) || (raw.operation !== 'replace' && raw.operation !== 'undo')) {
    throw new TranscriptIntegrityError(`${context}: invalid history operation content`)
  }
  if (
    typeof raw.baseRevision !== 'number' ||
    !Number.isInteger(raw.baseRevision) ||
    raw.baseRevision < 0
  ) {
    throw new TranscriptIntegrityError(`${context}: invalid history base revision`)
  }
  if (!Array.isArray(raw.visible)) {
    throw new TranscriptIntegrityError(`${context}: invalid visible references`)
  }
  const visible: string[] = []
  const seen = new Set<string>()
  for (const entry of raw.visible) {
    if (typeof entry !== 'string' || entry.length === 0 || seen.has(entry)) {
      throw new TranscriptIntegrityError(`${context}: invalid visible reference`)
    }
    seen.add(entry)
    visible.push(entry)
  }
  if (raw.operation === 'replace') {
    return { operation: 'replace', baseRevision: raw.baseRevision, visible }
  }
  if (typeof raw.targetOperationID !== 'string' || raw.targetOperationID.length === 0) {
    throw new TranscriptIntegrityError(`${context}: undo operation is missing its target`)
  }
  return {
    operation: 'undo',
    baseRevision: raw.baseRevision,
    visible,
    targetOperationID: raw.targetOperationID,
  }
}

function parseStoredRecord(raw: unknown, context: string): StoredRecord {
  if (!isObject(raw)) throw new TranscriptIntegrityError(`${context}: record is not an object`)
  if (raw.version !== RECORD_FORMAT_VERSION) {
    throw new TranscriptIntegrityError(`${context}: unsupported record format version`)
  }
  if (typeof raw.sequence !== 'number' || !Number.isInteger(raw.sequence) || raw.sequence < 1) {
    throw new TranscriptIntegrityError(`${context}: invalid record sequence`)
  }
  if (typeof raw.id !== 'string' || raw.id.length === 0) {
    throw new TranscriptIntegrityError(`${context}: invalid record identity`)
  }
  if (
    typeof raw.recordedAt !== 'number' ||
    !Number.isInteger(raw.recordedAt) ||
    raw.recordedAt < 0
  ) {
    throw new TranscriptIntegrityError(`${context}: invalid record timestamp`)
  }
  if (typeof raw.checksum !== 'string' || !CHECKSUM_PATTERN.test(raw.checksum)) {
    throw new TranscriptIntegrityError(`${context}: invalid record checksum`)
  }
  if (raw.kind !== 'message' && raw.kind !== 'history-op') {
    throw new TranscriptIntegrityError(`${context}: invalid record kind`)
  }
  const content =
    raw.kind === 'message'
      ? parseMessageContent(raw.content, context)
      : parseHistoryOperationContent(raw.content, context)
  const checksumInput = { ...raw }
  delete checksumInput.checksum
  const checksum = hashCanonicalValue(checksumInput as unknown as JsonValue)
  if (checksum !== raw.checksum) {
    throw new TranscriptIntegrityError(`${context}: record checksum mismatch for ${raw.id}`)
  }
  if (raw.kind === 'message') {
    return {
      version: RECORD_FORMAT_VERSION,
      sequence: raw.sequence,
      kind: 'message',
      id: raw.id,
      recordedAt: raw.recordedAt,
      content: content as StoredMessageContent,
      checksum,
    }
  }
  return {
    version: RECORD_FORMAT_VERSION,
    sequence: raw.sequence,
    kind: 'history-op',
    id: raw.id,
    recordedAt: raw.recordedAt,
    content: content as StoredHistoryOperationContent,
    checksum,
  }
}

export function buildMessageRecord(input: {
  sequence: number
  id: string
  recordedAt: number
  message: JsonValue
}): StoredMessageRecord {
  const message = JSON.parse(canonicalJson(input.message)) as JsonValue
  const content: StoredMessageContent = {
    contentHash: hashMessageContent(message),
    message,
  }
  const checksum = computeRecordChecksum({
    version: RECORD_FORMAT_VERSION,
    sequence: input.sequence,
    kind: 'message',
    id: input.id,
    recordedAt: input.recordedAt,
    content,
  })
  return {
    version: RECORD_FORMAT_VERSION,
    sequence: input.sequence,
    kind: 'message',
    id: input.id,
    recordedAt: input.recordedAt,
    content,
    checksum,
  }
}

export function buildHistoryOperationRecord(input: {
  sequence: number
  id: string
  recordedAt: number
  content: StoredHistoryOperationContent
}): StoredHistoryOperationRecord {
  const checksum = computeRecordChecksum({
    version: RECORD_FORMAT_VERSION,
    sequence: input.sequence,
    kind: 'history-op',
    id: input.id,
    recordedAt: input.recordedAt,
    content: input.content,
  })
  return {
    version: RECORD_FORMAT_VERSION,
    sequence: input.sequence,
    kind: 'history-op',
    id: input.id,
    recordedAt: input.recordedAt,
    content: input.content,
    checksum,
  }
}

export function serializeRecordLine(record: StoredRecord): string {
  return JSON.stringify(record)
}

export type ParsedJsonl = {
  records: StoredRecord[]
  /** Bytes belonging to complete, valid records. */
  validBytes: number
  /** Trailing bytes after the last complete record (torn final write). */
  tornBytes: number
}

export function parseJsonlBuffer(
  buffer: Buffer,
  options: { allowTornFinal: boolean; context: string }
): ParsedJsonl {
  const records: StoredRecord[] = []
  let offset = 0
  let tornBytes = 0
  let expectedSequence: number | undefined

  while (offset < buffer.length) {
    const newline = buffer.indexOf(0x0a, offset)
    if (newline === -1) {
      if (options.allowTornFinal) {
        tornBytes = buffer.length - offset
        break
      }
      throw new TranscriptIntegrityError(`${options.context}: unterminated final record`)
    }
    const lineBytes = buffer.subarray(offset, newline)
    const lineNumber = records.length + 1
    const context = `${options.context} record ${lineNumber}`
    if (lineBytes.length === 0) {
      throw new TranscriptIntegrityError(`${context}: empty record line`)
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(lineBytes.toString('utf8')) as unknown
    } catch {
      throw new TranscriptIntegrityError(`${context}: invalid JSON`)
    }
    const record = parseStoredRecord(parsed, context)
    if (expectedSequence !== undefined && record.sequence !== expectedSequence + 1) {
      throw new TranscriptIntegrityError(`${context}: non-contiguous record sequence`)
    }
    expectedSequence = record.sequence
    records.push(record)
    offset = newline + 1
  }

  return { records, validBytes: offset, tornBytes }
}

export function validateCombinedRecords(records: StoredRecord[], context: string): void {
  let expectedSequence = 1
  const ids = new Set<string>()
  for (const record of records) {
    if (record.sequence !== expectedSequence) {
      throw new TranscriptIntegrityError(
        `${context}: expected sequence ${expectedSequence}, found ${record.sequence}`
      )
    }
    if (ids.has(record.id)) {
      throw new TranscriptIntegrityError(`${context}: duplicate record identity ${record.id}`)
    }
    ids.add(record.id)
    expectedSequence += 1
  }
}
