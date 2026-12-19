import { Link } from 'react-router'
import type { ClaraSpace } from '@clara/api-contract'
import { SpinnerIcon } from '@phosphor-icons/react'
import {
  runningThreadContext,
  runningThreadPathForThread,
  type RunningThreadItem,
} from '@/features/running/running-tools'
import { formatDuration } from '@/lib/format'
import { RunningSubagentChip } from './running-subagent-chip'

export function RunningThreadRow({
  item,
  spacesByID,
  now,
}: {
  item: RunningThreadItem
  spacesByID: ReadonlyMap<string, ClaraSpace>
  now: number
}) {
  const { thread } = item
  const path = runningThreadPathForThread(thread)
  const title = thread.title || 'Untitled thread'
  const context = runningThreadContext(thread, spacesByID, item.device.hostname)
  const updated = formatDuration(thread.time.updated, now)

  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span
        className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-emerald-500"
        aria-hidden="true"
      >
        <SpinnerIcon className="size-3.5 animate-spin" />
      </span>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {path ? (
              <Link
                to={path}
                className="min-w-0 max-w-full truncate text-xs font-medium text-foreground underline-offset-2 hover:underline"
                title={title}
              >
                {title}
              </Link>
            ) : (
              <span className="min-w-0 max-w-full truncate text-xs font-medium text-foreground">
                {title}
              </span>
            )}
            {item.isSubagent ? <RunningSubagentChip /> : null}
          </div>
          <span className="shrink-0 font-mono text-[11px] tabular-nums leading-5 text-muted-foreground">
            {updated}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          <span className="text-emerald-500">Running</span>
          {context ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{context}</span>
            </>
          ) : null}
        </div>
      </div>
    </li>
  )
}
