import { useEffect, useMemo, useState } from 'react'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { InfoHeading, InfoSection } from '@/components/layout/thread-info-parts'
import { Text } from '@clara/ui/components/typography'
import { summarizeThreadActivity } from '@/features/chat/thread-activity'
import { formatCount, formatDurationMs } from '@/lib/format'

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
    <div>
      <InfoSection
        label="Activity details"
        facts={[
          { label: 'Average turn', value: average },
          { label: 'Total elapsed', value: duration },
        ]}
        className="space-y-1"
      >
        <InfoHeading label="Activity" value={`${formatDurationMs(activity.activeMs)} active`} />
        <Text variant="inherit" tone="muted" className="tabular-nums">
          {formatCount(activity.turns)} {activity.turns === 1 ? 'turn' : 'turns'} ·{' '}
          {formatCount(activity.toolCalls)} {activity.toolCalls === 1 ? 'tool call' : 'tool calls'}
        </Text>
      </InfoSection>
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
