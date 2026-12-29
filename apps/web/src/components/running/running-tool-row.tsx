import { Link } from 'react-router'
import type { ClaraRunningHarness, ClaraRunningTool } from '@clara/api-contract'
import { isSubagentThread } from '@clara/shared-types'
import { ClockIcon, SpinnerIcon } from '@phosphor-icons/react'
import { InlineCode, ListItem, Text, TextLink } from '@clara/ui/components/typography'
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
    <ListItem className="flex items-start gap-3 px-4 py-3">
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
              <InlineCode className="line-clamp-3 rounded-none bg-transparent px-0 py-0 whitespace-pre-wrap break-words font-mono leading-5 text-foreground">
                {tool.command}
              </InlineCode>
            ) : (
              <Text as="p" variant="caption" className="truncate leading-5">
                <Text as="span" weight="medium" className="text-foreground">
                  {tool.name}
                </Text>
                {tool.summary ? (
                  <Text as="span" tone="muted">
                    {' '}
                    · {tool.summary}
                  </Text>
                ) : null}
              </Text>
            )}
          </div>
          <Text
            as="span"
            variant="caption"
            font="mono"
            tone="muted"
            className="shrink-0 tabular-nums leading-5"
          >
            {formatDuration(tool.startedAt, now)}
          </Text>
        </div>

        <Text
          as="div"
          variant="caption"
          tone="muted"
          className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
        >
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
              <TextLink
                asChild
                variant="quiet"
                className="inline-flex min-w-0 max-w-full items-center gap-1 text-foreground underline-offset-2"
              >
                <Link to={path} title={title}>
                  <span className="truncate">{title}</span>
                </Link>
              </TextLink>
            ) : (
              <span className="truncate">{title}</span>
            )}
            {subagent ? <RunningSubagentChip /> : null}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{harnessLabel(harnesses, tool.harnessID)}</span>
        </Text>
      </div>
    </ListItem>
  )
}
