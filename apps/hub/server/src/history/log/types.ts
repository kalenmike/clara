export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue }
export type JsonObject = { [key: string]: JsonValue }

/** Format version for every stored record. */
export const RECORD_FORMAT_VERSION = 1 as const
/** Format version for the per-thread manifest. */
export const MANIFEST_FORMAT_VERSION = 1 as const

export type StoredMessageContent = {
  contentHash: string
  message: JsonValue
}

export type StoredReplaceOperationContent = {
  operation: 'replace'
  baseRevision: number
  visible: string[]
}

export type StoredUndoOperationContent = {
  operation: 'undo'
  baseRevision: number
  visible: string[]
  targetOperationID: string
}

export type StoredHistoryOperationContent =
  StoredReplaceOperationContent | StoredUndoOperationContent

type StoredRecordBase = {
  version: typeof RECORD_FORMAT_VERSION
  sequence: number
  id: string
  recordedAt: number
  checksum: string
}

export type StoredMessageRecord = StoredRecordBase & {
  kind: 'message'
  content: StoredMessageContent
}

export type StoredHistoryOperationRecord = StoredRecordBase & {
  kind: 'history-op'
  content: StoredHistoryOperationContent
}

export type StoredRecord = StoredMessageRecord | StoredHistoryOperationRecord

export type SegmentCompression = 'none' | 'gzip'

export type SegmentManifest = {
  id: string
  number: number
  /** Path relative to the thread directory, for example `segments/seg-000001.ndjson`. */
  file: string
  sealed: boolean
  compression: SegmentCompression
  recordCount: number
  firstSequence: number | null
  lastSequence: number | null
  /** Stored bytes on disk. */
  bytes: number
  /** Uncompressed JSONL bytes. */
  uncompressedBytes: number
  /** SHA-256 of the uncompressed JSONL bytes, recorded when sealed. */
  checksum: string | null
  createdAt: number
  sealedAt: number | null
}

export type ThreadManifest = {
  version: typeof MANIFEST_FORMAT_VERSION
  threadID: string
  createdAt: number
  updatedAt: number
  revision: number
  lastSequence: number
  recordCount: number
  messageCount: number
  historyOperationCount: number
  segments: SegmentManifest[]
}

export type TranscriptLogOptions = {
  rootDir: string
  /** Roll the active segment before it would exceed this many records. */
  maxSegmentRecords?: number
  /** Roll the active segment before appending would exceed this many bytes. */
  maxSegmentBytes?: number
  /** gzip compression level for sealed segments. */
  gzipLevel?: number
}

export type AppendMessageInput = {
  /** Stable message record identity. Replaying the same ID with the same content is a no-op. */
  id: string
  /** JSON-serializable message payload. */
  message: unknown
}

export type AppendReplaceOperationInput = {
  /** Stable history operation identity. Replaying the same ID with the same content is a no-op. */
  id: string
  /** Current thread revision observed before composing the replacement view. */
  baseRevision: number
  /** Ordered message record IDs selected as the new current view. */
  visible: string[]
}

export type AppendUndoOperationInput = {
  /** Stable history operation identity. Replaying the same ID with the same target is a no-op. */
  id: string
  /** Current thread revision observed before requesting the undo. */
  baseRevision: number
  /** Earlier history operation whose selection this undo restores. */
  targetOperationID: string
}

export type AppendStatus = 'appended' | 'duplicate'

export type AppendMessageResult = {
  status: AppendStatus
  record: StoredMessageRecord
}

export type AppendOperationResult = {
  status: AppendStatus
  record: StoredHistoryOperationRecord
}

export type SealResult = {
  sealed: SegmentManifest
  nextSegmentNumber: number
}

export type FoldedCurrentEntry =
  | {
      state: 'resolved'
      recordID: string
      sequence: number
      contentHash: string
      message: JsonValue
    }
  | {
      state: 'unresolved'
      recordID: string
    }

export type TranscriptMessage = {
  recordID: string
  sequence: number
  recordedAt: number
  contentHash: string
  message: JsonValue
  retained: boolean
}

export type TranscriptOperation = {
  recordID: string
  sequence: number
  recordedAt: number
  operation: 'replace' | 'undo'
  baseRevision: number
  visible: string[]
  targetOperationID?: string
  unresolvedRefs: string[]
}

export type TranscriptSnapshot = {
  threadID: string
  revision: number
  lastSequence: number
  status: 'complete' | 'incomplete'
  unresolvedRefs: string[]
  current: FoldedCurrentEntry[]
  messages: TranscriptMessage[]
  retainedMessages: TranscriptMessage[]
  supersededMessages: TranscriptMessage[]
  operations: TranscriptOperation[]
  segments: SegmentManifest[]
  recordCount: number
  messageCount: number
  historyOperationCount: number
}

export type ThreadSummary = {
  threadID: string
  createdAt: number
  updatedAt: number
  revision: number
  lastSequence: number
  recordCount: number
  messageCount: number
  historyOperationCount: number
  segmentCount: number
  sealedSegmentCount: number
}
