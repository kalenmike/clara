import { useSyncExternalStore } from 'react'
import type { ClaraThread } from '@clara/api-contract'

/** Threads shown as archived before the hub confirms, with the time to show. */
export type PendingArchives = ReadonlyMap<string, number>

type ArchiveJob = { archivedAt: number; threadIDs: ReadonlySet<string> }

/**
 * Archive jobs in flight, held in memory only. A reload drops them and shows
 * whatever the hub recorded. Jobs stay separate so that a failure in one never
 * restores rows that belong to another.
 */
const jobs = new Map<string, ArchiveJob>()
const listeners = new Set<() => void>()
let snapshot: PendingArchives = new Map()

function publish(): void {
  const next = new Map<string, number>()
  for (const job of jobs.values()) {
    for (const threadID of job.threadIDs) next.set(threadID, job.archivedAt)
  }
  snapshot = next
  for (const listener of listeners) listener()
}

/** Show a job's threads as archived right away. */
export function startArchiveJob(
  jobID: string,
  threadIDs: readonly string[],
  archivedAt = Date.now()
): void {
  jobs.set(jobID, { archivedAt, threadIDs: new Set(threadIDs) })
  publish()
}

/** Put the threads a job could not archive back where they were. */
export function restoreArchiveJobThreads(jobID: string, threadIDs: readonly string[]): void {
  const job = jobs.get(jobID)
  if (!job || threadIDs.length === 0) return
  const remaining = new Set(job.threadIDs)
  for (const threadID of threadIDs) remaining.delete(threadID)
  jobs.set(jobID, { ...job, threadIDs: remaining })
  publish()
}

/** Forget a job, leaving its threads as the hub reports them. */
export function finishArchiveJob(jobID: string): void {
  if (jobs.delete(jobID)) publish()
}

export function readPendingArchives(): PendingArchives {
  return snapshot
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePendingArchives(): PendingArchives {
  return useSyncExternalStore(subscribe, readPendingArchives, readPendingArchives)
}

/** Overlay the pending archive time on listed threads the hub still has active. */
export function applyPendingArchives(
  threads: ClaraThread[],
  pending: PendingArchives
): ClaraThread[] {
  if (!threads.some((thread) => pending.has(thread.id))) return threads
  return threads.map((thread) => {
    const archived = pending.get(thread.id)
    if (archived === undefined || thread.time.archived != null) return thread
    return { ...thread, time: { ...thread.time, archived } }
  })
}
