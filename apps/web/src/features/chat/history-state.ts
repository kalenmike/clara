import type { ClaraThreadMessagesHistory } from '@clara/api-contract'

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
