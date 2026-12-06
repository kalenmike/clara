import type { ReactNode } from 'react'
import { PulseIcon, FlagIcon, TrophyIcon } from '@phosphor-icons/react'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { Markdown } from '@/components/chat/markdown'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { caseSummarySections } from '@/features/cases/case-presentation'

/** The hub-provided intent, current state, and outcome text. */
export function CaseSummarySections({ detail }: { detail: ClaraCaseDetail }) {
  const sections = caseSummarySections(detail)

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <SummaryCard
        title="Intent"
        icon={<FlagIcon className="size-3.5 text-muted-foreground" />}
        text={sections.intent}
        empty="No intent summary yet."
      />
      <SummaryCard
        title="Current state"
        icon={<PulseIcon className="size-3.5 text-muted-foreground" />}
        text={sections.current}
        empty="No current summary yet."
      />
      <SummaryCard
        title="Outcome"
        icon={<TrophyIcon className="size-3.5 text-muted-foreground" />}
        text={sections.outcome}
        empty="No outcome summary yet."
      />
    </div>
  )
}

function SummaryCard({
  title,
  icon,
  text,
  empty,
}: {
  title: string
  icon: ReactNode
  text?: string
  empty: string
}) {
  return (
    <Card className="py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-1.5 text-xs font-medium">
          {icon}
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4">
        {text ? (
          <Markdown className="text-xs leading-relaxed">{text}</Markdown>
        ) : (
          <p className="text-xs text-muted-foreground">{empty}</p>
        )}
      </CardContent>
    </Card>
  )
}
