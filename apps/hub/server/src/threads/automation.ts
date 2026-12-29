import type { ClaraThread } from '@clara/api-contract'

type ThreadLike = Pick<ClaraThread, 'metadata'> | { metadata?: Record<string, unknown> }

/** Metadata the hub stamps on its own hidden automation threads. */
const AUTOMATION_METADATA_KEY = 'automation'

export function isAutomationThread(thread: ThreadLike): boolean {
  return thread.metadata?.[AUTOMATION_METADATA_KEY] === true
}
