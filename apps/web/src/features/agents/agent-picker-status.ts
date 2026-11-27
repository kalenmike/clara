export type AgentPickerStatus = 'loading' | 'error' | 'empty' | 'ready'

type AgentPickerQueryState = {
  data: readonly unknown[] | undefined
  isPending: boolean
  isError: boolean
}

/**
 * The agent control stays visible in every catalog state, so its menu needs to
 * tell a first load, a failed request, and a successful empty list apart. A
 * cached list wins over an error: a stale choice is more useful than a retry
 * notice.
 */
export function agentPickerStatus(query: AgentPickerQueryState): AgentPickerStatus {
  if ((query.data?.length ?? 0) > 0) return 'ready'
  if (query.isError) return 'error'
  if (query.isPending) return 'loading'
  return 'empty'
}
