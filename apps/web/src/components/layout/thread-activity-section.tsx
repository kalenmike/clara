import { useEffect, useMemo, useState } from 'react'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { summarizeThreadActivity } from '@/features/chat/thread-activity'
import { formatCount, formatDurationMs } from '@/lib/format'
import { TimerIcon } from '@phosphor-icons/react'

export function ThreadActivitySection({
  messages,
  running,
}: {
  messages: readonly ClaraThreadMessage[]
  running: boolean
}) {
  const now = useRunningNow(running)
  const activity = useMemo(
    () => summarizeThreadActivity(messages, { running, now }),
    [messages, running, now]
  )
  const average = activity.averageMs === undefined ? '—' : formatDurationMs(activity.averageMs)
  const duration =
    activity.threadDurationMs === undefined ? '—' : formatDurationMs(activity.threadDurationMs)

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <TimerIcon className="size-3.5" /> Activity
        </span>
        <span className="font-mono text-[10px]">{formatDurationMs(activity.activeMs)} active</span>
      </div>
      <p className="font-mono text-[10px]">
        {formatCount(activity.turns)} {activity.turns === 1 ? 'turn' : 'turns'} ·{' '}
        {formatCount(activity.toolCalls)} tool calls · {formatCount(activity.toolContext)} tool
        context
      </p>
      <p className="font-mono text-[10px] text-muted-foreground">
        {average} average · {duration} wall clock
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
