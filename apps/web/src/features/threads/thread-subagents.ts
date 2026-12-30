import type { ClaraThread, ClaraThreadActiveOutput } from '@clara/api-contract'
import { isSubagentThread } from '@clara/shared-types'

export {
  hasRunningSubagent,
  isSubagentThread,
  runningSubagents,
  subagentThreads,
} from '@clara/shared-types'

/**
 * Split threads into the rows a mailbox may render. A non-fork child is a
 * delegated run and stays in its thread's Sub-agents dock; roots and forks are
 * the only rows the sidebar admits. The decision is structural, so it never
 * waits on a harness catalog or flips when one fails.
 */
export function threadRows(threads: readonly ClaraThread[]): ClaraThread[] {
  return threads.filter((thread) => !isSubagentThread(thread))
}

export type ThreadListState = 'loading' | 'checking' | 'ready'

/**
 * What the mailbox should show while rows settle. Only the first page of the
 * thread list replaces the list with placeholders; an item waiting on its own
 * mailbox signals keeps the other rows visible. When every row is still
 * settling, the list shows a compact checking state instead of a skeleton.
 */
export function threadListState({
  threadsLoading,
  rowCount,
  totalCount,
  mailboxPending,
}: {
  threadsLoading: boolean
  rowCount: number
  totalCount: number
  mailboxPending: boolean
}): ThreadListState {
  if (threadsLoading) return 'loading'
  if (rowCount === 0 && totalCount > 0 && mailboxPending) return 'checking'
  return 'ready'
}

/**
 * Parent threads with a delegated child run still active. Sub-agent rows stay
 * out of the mailbox, so the parent keeps its Attention mark and only adds the
 * live pulse.
 */
export function runningSubagentParentIDs(
  threads: readonly ClaraThread[],
  active: ClaraThreadActiveOutput | undefined
): Set<string> {
  const parents = new Set<string>()
  if (!active) return parents
  for (const thread of threads) {
    if (!thread.parentID || thread.fork || !active[thread.id]) continue
    parents.add(thread.parentID)
  }
  return parents
}
