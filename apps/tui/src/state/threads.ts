import type { ClaraSession } from '@clara/sdk'
import {
  isSubagentSession,
  resolveAttentionKind,
  resolveSessionMailbox,
  type SessionMailboxSignals,
} from '@clara/sdk'
import type { ThreadGroup, ThreadRow } from '../types.ts'

const SNOOZE_KEY = 'snoozed'

/**
 * The order the `/threads` picker renders. Inbox needs a person first, then
 * work that has not started, runs in flight, and sessions the person parked.
 */
const GROUP_ORDER: readonly ThreadGroup[] = ['inbox', 'drafts', 'outbox', 'snoozed']

/** A session is snoozed only when the server metadata says so. */
export function isSnoozedSession(session: Pick<ClaraSession, 'metadata'>): boolean {
  return session.metadata?.[SNOOZE_KEY] === true
}

/** A session is archived only when the server says so; titles never decide it. */
export function isArchivedSession(session: Pick<ClaraSession, 'time'>): boolean {
  return session.time.archived != null
}

/**
 * A session is unread when its newest completed turn has not been viewed.
 * The harness records the idle transition timestamp and advances `viewed` when a
 * client reports that it saw that transition.
 */
export function isSessionUnread(session: Pick<ClaraSession, 'time'>): boolean {
  const { idle, viewed, unread } = session.time
  if (unread !== undefined) return true
  return idle !== undefined && (viewed === undefined || idle > viewed)
}

/**
 * Fold sessions into the `/threads` picker rows.
 *
 * Archived sessions never appear and delegated child runs stay in their
 * parent's Sub-agents dock. A snoozed session lands in Snoozed regardless of
 * what the mailbox would say, so parking a session always takes it out of the
 * active groups. Everything else resolves through the shared mailbox helper.
 */
export function groupThreads(
  sessions: readonly ClaraSession[],
  signals: ReadonlyMap<string, SessionMailboxSignals>,
  running: Readonly<Record<string, unknown>> | undefined,
  awaitingInput: ReadonlySet<string>
): ThreadRow[] {
  const rows: ThreadRow[] = []

  for (const session of sessions) {
    if (isArchivedSession(session)) continue
    if (isSubagentSession(session)) continue

    const isRunning = Boolean(running?.[session.id])
    const isAwaiting = awaitingInput.has(session.id)
    const signalsForSession = signals.get(session.id)
    const kind = resolveAttentionKind(signalsForSession, session.agent, isAwaiting)

    let group: ThreadGroup
    if (isSnoozedSession(session)) {
      group = 'snoozed'
    } else {
      const mailbox = resolveSessionMailbox(signalsForSession, {
        running: isRunning,
        awaitingInput: isAwaiting,
      })
      group = mailbox === 'outbox' ? 'outbox' : mailbox === 'draft' ? 'drafts' : 'inbox'
    }

    rows.push({
      session,
      group,
      kind,
      running: isRunning,
      unread: isSessionUnread(session),
    })
  }

  const rank = new Map(GROUP_ORDER.map((group, index) => [group, index]))
  rows.sort((a, b) => {
    const groupDelta = (rank.get(a.group) ?? 0) - (rank.get(b.group) ?? 0)
    if (groupDelta !== 0) return groupDelta
    return b.session.time.updated - a.session.time.updated
  })

  return rows
}
