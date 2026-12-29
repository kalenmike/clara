import { Link } from 'react-router'
import { ArrowBendUpLeftIcon } from '@phosphor-icons/react'
import type { ClaraThread } from '@clara/api-contract'
import { isSubagentThread } from '@/features/threads/thread-subagents'

/** A compact link from a subthread title back to its parent thread. */
export function ThreadParentLink({
  thread,
  spaceID,
}: {
  thread: Pick<ClaraThread, 'parentID' | 'fork'> | undefined
  spaceID: string | undefined
}) {
  const parentID = thread?.parentID
  if (!spaceID || !thread || !parentID || !isSubagentThread(thread)) return null

  const path = `/s/${encodeURIComponent(spaceID)}/t/${encodeURIComponent(parentID)}`

  return (
    <Link
      to={path}
      aria-label="Open parent thread"
      title="Open parent thread"
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ArrowBendUpLeftIcon className="size-3.5" />
    </Link>
  )
}
