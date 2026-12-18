import type { ClaraThreadMessage } from '@clara/api-contract'
import { hashMessageContent, type JsonValue, type TranscriptSnapshot } from './log/index.ts'

export type DesiredMessageRecord = {
  recordID: string
  contentHash: string
  message: JsonValue
}

export type MessageAnchor = {
  messageID: string
  contentHash: string
  recordID: string
}

export type MessageIdentity = MessageAnchor

export type ReconcilePlan =
  | { kind: 'unchanged' }
  | { kind: 'append-suffix'; append: DesiredMessageRecord[] }
  | {
      kind: 'replace'
      append: DesiredMessageRecord[]
      visible: string[]
    }

/**
 * Deterministic record identity for one adapter message. Including both the
 * adapter message ID and its canonical content hash makes an edit produce a new
 * immutable record while an unchanged replay resolves to the same ID.
 */
export function messageIdentity(message: ClaraThreadMessage, occurrence = 0): MessageIdentity {
  const contentHash = hashMessageContent(message)
  const base = `message:${message.id}:${contentHash.slice('sha256:'.length)}`
  return {
    messageID: message.id,
    contentHash,
    recordID: occurrence === 0 ? base : `${base}:${occurrence}`,
  }
}

export function desiredRecords(messages: readonly ClaraThreadMessage[]): DesiredMessageRecord[] {
  const counts = new Map<string, number>()
  return messages.map((message) => {
    const base = `message:${message.id}:${hashMessageContent(message).slice('sha256:'.length)}`
    const occurrence = counts.get(base) ?? 0
    counts.set(base, occurrence + 1)
    const identity = messageIdentity(message, occurrence)
    return {
      recordID: identity.recordID,
      contentHash: identity.contentHash,
      message: message as unknown as JsonValue,
    }
  })
}

/** Deterministic replace operation identity for a proven base and view. */
export function replaceOperationID(
  baseRevision: number,
  desired: readonly DesiredMessageRecord[]
): string {
  const digest = hashMessageContent({
    visible: desired.map((entry) => entry.recordID),
    contentHashes: desired.map((entry) => entry.contentHash),
  })
  return `replace:${baseRevision}:${digest}`
}

function matchesCurrent(
  entry: TranscriptSnapshot['current'][number],
  desired: DesiredMessageRecord
): boolean {
  return (
    entry.state === 'resolved' &&
    entry.recordID === desired.recordID &&
    entry.contentHash === desired.contentHash
  )
}

/**
 * Compare an ordered adapter snapshot with the folded log current view.
 * Identical views need no write, a resolved prefix appends a proven suffix,
 * and any edit/removal/compaction becomes missing immutable messages plus a
 * replace operation. Existing records are never rewritten or deleted.
 */
export function planReconcile(
  snapshot: TranscriptSnapshot,
  desired: readonly DesiredMessageRecord[]
): ReconcilePlan {
  const existingByID = new Map(snapshot.messages.map((message) => [message.recordID, message]))
  for (const entry of desired) {
    const existing = existingByID.get(entry.recordID)
    if (existing && existing.contentHash !== entry.contentHash) {
      throw new Error(`Transcript record ${entry.recordID} exists with different content`)
    }
  }

  const sameLength = snapshot.current.length === desired.length
  if (
    sameLength &&
    snapshot.current.every((entry, index) => matchesCurrent(entry, desired[index]!))
  ) {
    return { kind: 'unchanged' }
  }

  const prefixLength = snapshot.current.length
  const isResolvedPrefix =
    prefixLength <= desired.length &&
    snapshot.current.every((entry, index) => matchesCurrent(entry, desired[index]!)) &&
    desired.slice(prefixLength).every((entry) => !existingByID.has(entry.recordID))
  if (isResolvedPrefix) {
    return { kind: 'append-suffix', append: desired.slice(prefixLength) }
  }

  const append = desired.filter((entry) => !existingByID.has(entry.recordID))
  return {
    kind: 'replace',
    append,
    visible: desired.map((entry) => entry.recordID),
  }
}
