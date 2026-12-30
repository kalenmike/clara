import type { ClaraThread } from '@clara/api-contract'
import { resolveThreadMailbox, type ThreadMailboxSignals } from '@clara/shared-types'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { isSnoozedThread } from '@/features/threads/thread-snooze'

export type ThreadGroups = {
  attention: ClaraThread[]
  working: ClaraThread[]
  drafts: ClaraThread[]
  snoozed: ClaraThread[]
  archived: ClaraThread[]
}

/**
 * Merge the active and archived thread lists, keeping the archived copy when
 * both lists return the same thread.
 */
export function mergeThreadLists(
  threads: ClaraThread[],
  archivedThreads: ClaraThread[]
): ClaraThread[] {
  const byID = new Map<string, ClaraThread>()
  for (const thread of archivedThreads) byID.set(thread.id, thread)
  for (const thread of threads) {
    if (!byID.has(thread.id)) byID.set(thread.id, thread)
  }
  return [...byID.values()]
}

/** The timestamp that orders a thread within Archived. */
function archivedThreadTime(thread: Pick<ClaraThread, 'time'>): number {
  return thread.time.archived ?? thread.time.updated
}

export type ArchivedThreadDaySplit = {
  today: ClaraThread[]
  older: ClaraThread[]
}

/**
 * Split archived threads into rows archived since the local day start and
 * earlier rows, keeping the caller's order on both sides.
 */
export function splitArchivedThreadsByDay(
  threads: readonly ClaraThread[],
  dayStart: number
): ArchivedThreadDaySplit {
  const today: ClaraThread[] = []
  const older: ClaraThread[] = []
  for (const thread of threads) {
    if (archivedThreadTime(thread) >= dayStart) today.push(thread)
    else older.push(thread)
  }
  return { today, older }
}

/** Flatten cursor pages, keeping the first copy of a thread that repeats. */
export function mergeThreadPages(pages: readonly (readonly ClaraThread[])[]): ClaraThread[] {
  const byID = new Map<string, ClaraThread>()
  for (const page of pages) {
    for (const thread of page) {
      if (!byID.has(thread.id)) byID.set(thread.id, thread)
    }
  }
  return [...byID.values()]
}

/** Split threads into the sidebar's mailbox sections, newest first. */
export function groupThreadsByMailbox(
  threads: ClaraThread[],
  signals: ReadonlyMap<string, ThreadMailboxSignals>,
  running: Readonly<Record<string, unknown>> | undefined,
  awaitingInput: ReadonlySet<string>
): ThreadGroups {
  const attention: ClaraThread[] = []
  const working: ClaraThread[] = []
  const drafts: ClaraThread[] = []
  const snoozed: ClaraThread[] = []
  const archived: ClaraThread[] = []

  for (const thread of threads) {
    if (isArchivedThread(thread)) {
      archived.push(thread)
      continue
    }
    if (isSnoozedThread(thread)) {
      snoozed.push(thread)
      continue
    }
    const mailbox = resolveThreadMailbox(signals.get(thread.id), {
      running: Boolean(running?.[thread.id]),
      awaitingInput: awaitingInput.has(thread.id),
    })
    if (mailbox === 'outbox') working.push(thread)
    else if (mailbox === 'draft') drafts.push(thread)
    else attention.push(thread)
  }

  const byUpdated = (a: ClaraThread, b: ClaraThread) => b.time.updated - a.time.updated
  const byInboxed = (a: ClaraThread, b: ClaraThread) =>
    (b.time.inboxed ?? b.time.updated) - (a.time.inboxed ?? a.time.updated)
  attention.sort(byInboxed)
  working.sort(byUpdated)
  drafts.sort(byUpdated)
  snoozed.sort(byUpdated)
  archived.sort((a, b) => archivedThreadTime(b) - archivedThreadTime(a))

  return { attention, working, drafts, snoozed, archived }
}
