import { describe, expect, it } from 'vitest'
import type {
  AppendMessageInput,
  AppendMessageResult,
  AppendOperationResult,
  AppendReplaceOperationInput,
  AppendStatus,
  AppendUndoOperationInput,
  FoldedCurrentEntry,
  JsonObject,
  JsonPrimitive,
  JsonValue,
  SegmentCompression,
  SegmentManifest,
  StoredHistoryOperationContent,
  StoredHistoryOperationRecord,
  StoredMessageContent,
  StoredMessageRecord,
  StoredRecord,
  StoredReplaceOperationContent,
  StoredUndoOperationContent,
  ThreadManifest,
  ThreadSummary,
  TranscriptLogOptions,
  TranscriptMessage,
  TranscriptOperation,
  TranscriptSnapshot,
} from '../src/history/log/index.ts'

type PublicApiTypes = {
  messageInput: AppendMessageInput
  messageResult: AppendMessageResult
  operationResult: AppendOperationResult
  replaceInput: AppendReplaceOperationInput
  status: AppendStatus
  undoInput: AppendUndoOperationInput
  foldedEntry: FoldedCurrentEntry
  jsonObject: JsonObject
  jsonPrimitive: JsonPrimitive
  jsonValue: JsonValue
  compression: SegmentCompression
  segment: SegmentManifest
  operationContent: StoredHistoryOperationContent
  operationRecord: StoredHistoryOperationRecord
  messageContent: StoredMessageContent
  messageRecord: StoredMessageRecord
  record: StoredRecord
  replaceContent: StoredReplaceOperationContent
  undoContent: StoredUndoOperationContent
  manifest: ThreadManifest
  summary: ThreadSummary
  options: TranscriptLogOptions
  message: TranscriptMessage
  operation: TranscriptOperation
  snapshot: TranscriptSnapshot
}

describe('transcript log public API', () => {
  it('exports the documented types', () => {
    const typeSurface: PublicApiTypes | null = null
    expect(typeSurface).toBeNull()
  })
})
