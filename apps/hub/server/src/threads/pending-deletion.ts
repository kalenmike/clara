import type { HarnessMetadataStore, PendingThreadDeletion } from '../harness/metadata.ts'

type PendingDeletionMetadata = Partial<
  Pick<
    HarnessMetadataStore,
    | 'isThreadDeletionPending'
    | 'isHarnessThreadDeletionPending'
    | 'pendingThreadDeletionForHarnessThread'
  >
>

/**
 * Test doubles and older embedders may expose only the metadata methods they
 * use. Pending-delete checks default to false when the store has no such API.
 */
export function isThreadDeletionPending(metadata: unknown, publicID: string): boolean {
  const check = asPendingMetadata(metadata)?.isThreadDeletionPending
  return typeof check === 'function' ? check.call(metadata, publicID) : false
}

export function isHarnessThreadDeletionPending(
  metadata: unknown,
  harnessID: string,
  harnessThreadID: string
): boolean {
  const check = asPendingMetadata(metadata)?.isHarnessThreadDeletionPending
  return typeof check === 'function' ? check.call(metadata, harnessID, harnessThreadID) : false
}

function pendingThreadDeletionForHarnessThread(
  metadata: unknown,
  harnessID: string,
  harnessThreadID: string
): PendingThreadDeletion | undefined {
  const lookup = asPendingMetadata(metadata)?.pendingThreadDeletionForHarnessThread
  return typeof lookup === 'function'
    ? lookup.call(metadata, harnessID, harnessThreadID)
    : undefined
}

export function deletedThreadPublicID(
  metadata: unknown,
  harnessID: string,
  harnessThreadID: string
): string | undefined {
  const store = asPendingMetadata(metadata) as
    | (PendingDeletionMetadata & {
        publicIdForThread?: (harnessID: string, threadID: string) => string | undefined
      })
    | undefined
  return (
    store?.publicIdForThread?.(harnessID, harnessThreadID) ??
    pendingThreadDeletionForHarnessThread(metadata, harnessID, harnessThreadID)?.publicID
  )
}

export function pendingCapture(
  metadata: unknown,
  capture: { threadID: string; harnessID: string; harnessThreadID: string }
): boolean {
  return (
    isThreadDeletionPending(metadata, capture.threadID) ||
    isHarnessThreadDeletionPending(metadata, capture.harnessID, capture.harnessThreadID)
  )
}

export function pendingHarnessEvent(
  metadata: unknown,
  harnessID: string,
  event: { type: string; data: unknown }
): boolean {
  if (event.type === 'thread.deleted') return false
  const data = event.data as { threadID?: unknown } | null
  return (
    typeof data?.threadID === 'string' &&
    isHarnessThreadDeletionPending(metadata, harnessID, data.threadID)
  )
}

export function withoutPendingHistory<T extends { threadID: string; deleting: boolean }>(
  metadata: unknown,
  rows: readonly T[]
): T[] {
  return rows.filter((row) => !row.deleting && !isThreadDeletionPending(metadata, row.threadID))
}

export function withoutPendingHarnessThreads<T extends { threadID: string }>(
  metadata: unknown,
  harnessID: string,
  items: readonly T[]
): T[] {
  return items.filter((item) => !isHarnessThreadDeletionPending(metadata, harnessID, item.threadID))
}

function asPendingMetadata(metadata: unknown): PendingDeletionMetadata | undefined {
  return metadata && typeof metadata === 'object'
    ? (metadata as PendingDeletionMetadata)
    : undefined
}
