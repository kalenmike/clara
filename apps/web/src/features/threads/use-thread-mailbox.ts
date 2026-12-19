import { useMemo } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'

/**
 * Collect the signals that decide a thread's mailbox from the hub-maintained
 * inline summary on each listed thread. No message or form request is made on
 * load; live events refresh the thread list that carries these summaries.
 */
export function useThreadMailboxSignals(threads: ClaraThread[]) {
  const signals = useMemo(
    () =>
      new Map<string, ThreadMailboxSignals>(
        threads.flatMap((thread) => (thread.signals ? [[thread.id, thread.signals] as const] : []))
      ),
    [threads]
  )
  const pendingIDs = useMemo(() => new Set<string>(), [])

  return { signals, pending: false, pendingIDs }
}
