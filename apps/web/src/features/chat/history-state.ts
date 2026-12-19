import { useCallback, useRef, useState } from 'react'
import type { ClaraThreadMessagesHistory } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'

/** While a thread is still importing, poll briefly instead of waiting forever. */
export const HISTORY_PENDING_REFRESH_MS = 1_500
export const HISTORY_PENDING_REFRESH_LIMIT = 20

export function historyRefetchInterval(
  history: ClaraThreadMessagesHistory | undefined,
  dataUpdateCount: number
): number | false {
  if (history?.status !== 'pending') return false
  return dataUpdateCount < HISTORY_PENDING_REFRESH_LIMIT ? HISTORY_PENDING_REFRESH_MS : false
}

export type HistoryNotice = {
  kind: 'pending' | 'incomplete'
  title: string
  description: string
  gap?: string
  error?: string
}

/** Turn history metadata into a user-facing notice for pending or damaged captures. */
export function historyNoticeFor(
  history: ClaraThreadMessagesHistory | undefined
): HistoryNotice | undefined {
  if (!history) return undefined
  const gap = history.gap?.trim() || undefined
  const error = history.lastError?.trim() || undefined

  if (history.status === 'pending') {
    return {
      kind: 'pending',
      title: 'Importing saved history',
      description:
        'The hub is capturing this thread into its saved history. Messages will appear when the first capture finishes.',
    }
  }

  if (history.status === 'incomplete' || gap || error) {
    return {
      kind: 'incomplete',
      title: 'Saved history is incomplete',
      description: 'The hub could not finish the last capture, so some messages may be missing.',
      ...(gap ? { gap } : {}),
      ...(error ? { error } : {}),
    }
  }

  return undefined
}

/**
 * Capture one thread into the hub log before reading it again. A capture can
 * fail because history is disabled, the adapter is offline, or the hub is
 * older than this endpoint; the subsequent read still runs so the notice
 * reflects whatever the hub already has.
 */
export async function refreshThreadHistory(
  client: Pick<ClaraClient, 'history'> | null | undefined,
  threadID: string,
  refetch: () => Promise<unknown>
): Promise<void> {
  try {
    await client?.history.capture({ threadID })
  } catch {
    // Capture is best effort; the read below drives the visible result.
  }
  await refetch()
}

/**
 * Run the capture then refetch sequence while keeping `refreshing` true across
 * both requests, including the gap between them.
 */
export function useThreadHistoryRefresh(
  client: Pick<ClaraClient, 'history'> | null | undefined,
  threadID: string | undefined,
  refetch: () => Promise<unknown>
): { refreshing: boolean; refresh: () => void } {
  const [refreshing, setRefreshing] = useState(false)
  const run = useRef(0)
  const refresh = useCallback(() => {
    if (!threadID) return
    const current = (run.current += 1)
    setRefreshing(true)
    void refreshThreadHistory(client, threadID, refetch)
      .catch(() => undefined)
      .finally(() => {
        if (run.current === current) setRefreshing(false)
      })
  }, [client, refetch, threadID])
  return { refreshing, refresh }
}
