import type { ClaraThread, ClaraThreadMetadata } from '@clara/sdk'
import {
  isSubagentThread,
  resolveAttentionKind,
  resolveThreadMailbox,
  type ThreadMailboxSignals,
} from '@clara/sdk'
import type { ThreadGroup, ThreadRow } from '../types.ts'

const SNOOZE_KEY = 'snoozed'

/**
 * The order the `/threads` picker renders. Attention needs a person first, then
 * work that has not started, runs in flight, and threads the person parked.
 */
const GROUP_ORDER: readonly ThreadGroup[] = ['attention', 'drafts', 'working', 'snoozed']

/** A thread is snoozed only when the server metadata says so. */
export function isSnoozedThread(thread: Pick<ClaraThread, 'metadata'>): boolean {
  return thread.metadata?.[SNOOZE_KEY] === true
}

/** Mark a thread snoozed without dropping metadata written by other clients. */
export function snoozeMetadata(metadata: ClaraThread['metadata']): ClaraThreadMetadata {
  return { ...(metadata ?? {}), [SNOOZE_KEY]: true }
}

/**
 * Remove the snooze marker. The server replaces thread metadata wholesale, so
 * returning the remaining keys deletes the snoozed entry without touching
 * metadata written by other clients.
 */
export function unsnoozeMetadata(metadata: ClaraThread['metadata']): ClaraThreadMetadata {
  const next: ClaraThreadMetadata = { ...(metadata ?? {}) }
  delete next[SNOOZE_KEY]
  return next
}

/** A thread is archived only when the server says so; titles never decide it. */
export function isArchivedThread(thread: Pick<ClaraThread, 'time'>): boolean {
  return thread.time.archived != null
}

/**
 * A thread is unread when its newest completed turn has not been viewed.
 * The harness records the idle transition timestamp and advances `viewed` when a
 * client reports that it saw that transition.
 */
export function isThreadUnread(thread: Pick<ClaraThread, 'time'>): boolean {
  const { idle, viewed, unread } = thread.time
  if (unread !== undefined) return true
  return idle !== undefined && (viewed === undefined || idle > viewed)
}

/**
 * Fold threads into the `/threads` picker rows.
 *
 * Archived threads never appear and delegated child runs stay in their
 * parent's Sub-agents dock. A snoozed thread lands in Snoozed regardless of
 * what the mailbox would say, so parking a thread always takes it out of the
 * active groups. Everything else resolves through the shared mailbox helper.
 */
export function groupThreads(
  threads: readonly ClaraThread[],
  signals: ReadonlyMap<string, ThreadMailboxSignals>,
  running: Readonly<Record<string, unknown>> | undefined,
  awaitingInput: ReadonlySet<string>
): ThreadRow[] {
  const rows: ThreadRow[] = []

  for (const thread of threads) {
    if (isArchivedThread(thread)) continue
    if (isSubagentThread(thread)) continue

    const isRunning = Boolean(running?.[thread.id])
    const isAwaiting = awaitingInput.has(thread.id)
    const signalsForThread = signals.get(thread.id)
    const kind = resolveAttentionKind(
      signalsForThread,
      thread.mode?.kind ?? (thread.agent === 'plan' ? 'plan' : 'act'),
      isAwaiting
    )

    let group: ThreadGroup
    if (isSnoozedThread(thread)) {
      group = 'snoozed'
    } else {
      const mailbox = resolveThreadMailbox(signalsForThread, {
        running: isRunning,
        awaitingInput: isAwaiting,
      })
      group = mailbox === 'outbox' ? 'working' : mailbox === 'draft' ? 'drafts' : 'attention'
    }

    rows.push({
      thread,
      group,
      kind,
      running: isRunning,
      unread: isThreadUnread(thread),
    })
  }

  const rank = new Map(GROUP_ORDER.map((group, index) => [group, index]))
  rows.sort((a, b) => {
    const groupDelta = (rank.get(a.group) ?? 0) - (rank.get(b.group) ?? 0)
    if (groupDelta !== 0) return groupDelta
    return b.thread.time.updated - a.thread.time.updated
  })

  return rows
}
