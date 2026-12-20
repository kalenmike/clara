import { useEffect, useMemo, useState } from 'react'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { summarizeThreadActivity } from '@/features/chat/thread-activity'
import { formatCount, formatDateTime, formatDurationMs, formatRelativeTime } from '@/lib/format'
import { TimerIcon } from '@phosphor-icons/react'

export function ThreadActivitySection({
  messages,
  running,
  created,
  updated,
}: {
  messages: readonly ClaraThreadMessage[]
  running: boolean
  created: number | undefined
  updated: number | undefined
}) {
  const now = useRunningNow(running)
  const activity = useMemo(
    () => summarizeThreadActivity(messages, { running, now }),
    [messages, running, now]
  )

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-muted-foreground">
        <TimerIcon className="size-3.5" /> Activity
      </div>
      <p className="font-mono text-[10px]">
        {formatCount(activity.turns)} {activity.turns === 1 ? 'turn' : 'turns'} ·{' '}
        {formatCount(activity.toolCalls)} tool calls · {formatCount(activity.toolContext)} tool
        context
      </p>
      <p className="font-mono text-[10px] text-muted-foreground">
        {formatDurationMs(activity.activeMs)} active ·{' '}
        {activity.averageMs === undefined ? '—' : formatDurationMs(activity.averageMs)} average
      </p>
      <div className="flex items-center justify-between text-[10px]">
        <span className="text-muted-foreground">thread duration</span>
        <span className="font-mono">
          {activity.threadDurationMs === undefined
            ? '—'
            : formatDurationMs(activity.threadDurationMs)}
        </span>
      </div>
      <p className="flex flex-wrap items-center gap-x-1 text-[10px] text-muted-foreground">
        <span>
          created{' '}
          <span title={formatDateTime(created)} className="text-foreground/80">
            {formatRelativeTime(created)}
          </span>
        </span>
        <span>·</span>
        <span>
          updated{' '}
          <span title={formatDateTime(updated)} className="text-foreground/80">
            {formatRelativeTime(updated)}
          </span>
        </span>
      </p>
    </div>
  )
}

function useRunningNow(running: boolean): number | undefined {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [running])
  return running ? now : undefined
}
