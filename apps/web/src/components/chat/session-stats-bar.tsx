import { useEffect, useState } from 'react'
import { Bot } from 'lucide-react'
import type { ClaraSession } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { formatSessionUsage } from '@/features/chat/session-usage'
import { useSessionCost } from '@/features/cost/use-session-cost'
import { formatSessionAge } from '@/lib/format'

/** How often the relative age refreshes while the bar stays open. */
const AGE_REFRESH_MS = 60_000

/**
 * A thin whole-session summary pinned below the header. Token and cost totals
 * come from the server rather than the lazily loaded pages, so the figures
 * stay whole for long conversations.
 */
export function SessionStatsBar({
  session,
  snapshot,
  harnessID,
}: {
  session: ClaraSession
  snapshot: ChatSnapshot
  /** Falls back to the session's own harness when omitted. */
  harnessID?: string
}) {
  const cost = useSessionCost(session, snapshot, harnessID)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), AGE_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [])

  const tokens = snapshot.tokens ?? session.tokens
  const agent = session.agent?.trim() || 'build'
  const text = formatSessionUsage(tokens, cost, formatSessionAge(session.time.created, now))

  return (
    <footer
      aria-label={`Active agent ${agent} and session usage`}
      className="flex shrink-0 items-center overflow-x-auto border-b bg-background px-3 pt-1.5 pb-1.5 text-[10px] whitespace-nowrap text-muted-foreground [scrollbar-width:none] md:text-xs [&::-webkit-scrollbar]:hidden"
    >
      <span className="flex shrink-0 items-center gap-1" title={`Active agent: ${agent}`}>
        <Bot className="size-3" aria-hidden="true" />
        <span className="font-medium text-foreground/80">{agent}</span>
      </span>
      <span aria-hidden="true" className="px-1.5 text-muted-foreground/60">
        ·
      </span>
      <span className="font-mono">{text}</span>
    </footer>
  )
}
