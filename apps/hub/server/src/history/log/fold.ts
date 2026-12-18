import type {
  FoldedCurrentEntry,
  SegmentManifest,
  StoredMessageRecord,
  StoredRecord,
  TranscriptMessage,
  TranscriptOperation,
  TranscriptSnapshot,
} from './types.ts'

type FoldedTranscript = {
  status: 'complete' | 'incomplete'
  unresolvedRefs: string[]
  current: FoldedCurrentEntry[]
  messages: TranscriptMessage[]
  retainedMessages: TranscriptMessage[]
  supersededMessages: TranscriptMessage[]
  operations: TranscriptOperation[]
  messageCount: number
  historyOperationCount: number
}

/** Raw visible reference order immediately before `beforeSequence`. */
export function foldVisibleRefsBefore(records: StoredRecord[], beforeSequence: number): string[] {
  let visible: string[] = []
  for (const record of records) {
    if (record.sequence >= beforeSequence) break
    if (record.kind === 'message') {
      if (!visible.includes(record.id)) visible.push(record.id)
    } else {
      visible = [...record.content.visible]
    }
  }
  return visible
}

function foldRecords(records: StoredRecord[]): FoldedTranscript {
  const messagesById = new Map<string, StoredMessageRecord>()
  const messageRecords: StoredMessageRecord[] = []
  const operationRecords: Extract<StoredRecord, { kind: 'history-op' }>[] = []
  let visibleRefs: string[] = []

  for (const record of records) {
    if (record.kind === 'message') {
      messagesById.set(record.id, record)
      messageRecords.push(record)
      if (!visibleRefs.includes(record.id)) visibleRefs.push(record.id)
    } else {
      operationRecords.push(record)
      visibleRefs = [...record.content.visible]
    }
  }

  const current: FoldedCurrentEntry[] = visibleRefs.map((recordID) => {
    const message = messagesById.get(recordID)
    if (!message) return { state: 'unresolved', recordID }
    return {
      state: 'resolved',
      recordID,
      sequence: message.sequence,
      contentHash: message.content.contentHash,
      message: message.content.message,
    }
  })

  const operations: TranscriptOperation[] = operationRecords.map((record) => {
    const unresolvedRefs = record.content.visible.filter((ref) => !messagesById.has(ref))
    const base = {
      recordID: record.id,
      sequence: record.sequence,
      recordedAt: record.recordedAt,
      operation: record.content.operation,
      baseRevision: record.content.baseRevision,
      visible: [...record.content.visible],
      unresolvedRefs,
    }
    if (record.content.operation === 'undo') {
      return { ...base, targetOperationID: record.content.targetOperationID }
    }
    return base
  })

  const visibleSet = new Set(visibleRefs)
  const messages: TranscriptMessage[] = messageRecords.map((record) => ({
    recordID: record.id,
    sequence: record.sequence,
    recordedAt: record.recordedAt,
    contentHash: record.content.contentHash,
    message: record.content.message,
    retained: visibleSet.has(record.id),
  }))

  const unresolved = new Set<string>()
  for (const entry of current) {
    if (entry.state === 'unresolved') unresolved.add(entry.recordID)
  }
  for (const operation of operations) {
    for (const ref of operation.unresolvedRefs) unresolved.add(ref)
  }
  const unresolvedRefs = [...unresolved].sort()

  return {
    status: unresolvedRefs.length === 0 ? 'complete' : 'incomplete',
    unresolvedRefs,
    current,
    messages,
    retainedMessages: messages.filter((message) => message.retained),
    supersededMessages: messages.filter((message) => !message.retained),
    operations,
    messageCount: messageRecords.length,
    historyOperationCount: operationRecords.length,
  }
}

export function buildSnapshot(input: {
  threadID: string
  records: StoredRecord[]
  segments: SegmentManifest[]
}): TranscriptSnapshot {
  const folded = foldRecords(input.records)
  const lastRecord = input.records[input.records.length - 1]
  const lastSequence = lastRecord?.sequence ?? 0
  return {
    threadID: input.threadID,
    revision: lastSequence,
    lastSequence,
    status: folded.status,
    unresolvedRefs: folded.unresolvedRefs,
    current: folded.current,
    messages: folded.messages,
    retainedMessages: folded.retainedMessages,
    supersededMessages: folded.supersededMessages,
    operations: folded.operations,
    segments: input.segments,
    recordCount: input.records.length,
    messageCount: folded.messageCount,
    historyOperationCount: folded.historyOperationCount,
  }
}
