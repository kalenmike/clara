import { Link } from 'react-router'
import type { ClaraRunningHarness, ClaraRunningTool } from '@clara/api-contract'
import { isSubagentThread } from '@clara/shared-types'
import { ClockIcon, SpinnerIcon } from '@phosphor-icons/react'
import { cn } from '@clara/ui/lib/utils'
import {
  confirmedHarnessIDs,
  harnessLabel,
  runningThreadPath,
  runningToolStatusLabel,
} from '@/features/running/running-tools'
import { formatDuration } from '@/lib/format'
import { RunningBackgroundChip } from './running-background-chip'
import { RunningSubagentChip } from './running-subagent-chip'

export function RunningToolRow({
  tool,
  harnesses,
  now,
  context,
}: {
  tool: ClaraRunningTool
  harnesses: readonly ClaraRunningHarness[]
  now: number
  /** Extra location text for rows shown outside their Space/Project group. */
  context?: string
}) {
  const live = confirmedHarnessIDs(harnesses).has(tool.harnessID)
  const confirmed = live && tool.status !== 'waiting'
  const path = runningThreadPath(tool)
  const title = tool.thread.title || 'Untitled thread'
  const statusLabel = runningToolStatusLabel(tool, live)
  const subagent = isSubagentThread(tool.thread)

  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span
        className={cn(
          'mt-0.5 flex size-4 shrink-0 items-center justify-center',
          tool.status === 'waiting'
            ? 'text-amber-500'
            : confirmed
              ? 'text-emerald-500'
              : 'text-muted-foreground'
        )}
        aria-hidden="true"
      >
        {confirmed ? (
          <SpinnerIcon className="size-3.5 animate-spin" />
        ) : (
          <ClockIcon className="size-3.5" />
        )}
      </span>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            {tool.kind === 'command' && tool.command ? (
              <code className="line-clamp-3 whitespace-pre-wrap break-words font-mono text-xs leading-5 text-foreground">
                {tool.command}
              </code>
            ) : (
              <p className="truncate text-xs leading-5">
                <span className="font-medium text-foreground">{tool.name}</span>
                {tool.summary ? (
                  <span className="text-muted-foreground"> · {tool.summary}</span>
                ) : null}
              </p>
            )}
          </div>
          <span className="shrink-0 font-mono text-[11px] tabular-nums leading-5 text-muted-foreground">
            {formatDuration(tool.startedAt, now)}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          <span
            className={cn(
              tool.status === 'waiting'
                ? 'text-amber-500'
                : confirmed
                  ? 'text-emerald-500'
                  : undefined
            )}
          >
            {statusLabel}
          </span>
          {tool.background ? <RunningBackgroundChip /> : null}
          {context ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{context}</span>
            </>
          ) : null}
          <span aria-hidden="true">·</span>
          <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
            {path ? (
              <Link
                to={path}
                className="inline-flex min-w-0 max-w-full items-center gap-1 text-foreground underline-offset-2 hover:underline"
                title={title}
              >
                <span className="truncate">{title}</span>
              </Link>
            ) : (
              <span className="truncate">{title}</span>
            )}
            {subagent ? <RunningSubagentChip /> : null}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{harnessLabel(harnesses, tool.harnessID)}</span>
        </div>
      </div>
    </li>
  )
}
