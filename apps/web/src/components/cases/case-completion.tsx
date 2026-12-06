import type { ClaraCaseCompletion } from '@clara/api-contract'
import {
  completionCount,
  completionLabel,
  completionTitle,
} from '@/features/cases/case-presentation'
import { cn } from '@clara/ui/lib/utils'

/** The hub owns the rate; this only formats it and draws the bar. */
export function CaseCompletion({
  completion,
  showCount = true,
  className,
}: {
  completion: ClaraCaseCompletion
  showCount?: boolean
  className?: string
}) {
  const rate = completion.rate
  const noPlan = rate === undefined
  const percent = rate === undefined ? 0 : Math.min(100, Math.max(0, Math.round(rate * 100)))

  return (
    <span
      className={cn('inline-flex items-center gap-2 text-[11px]', className)}
      title={completionTitle(completion)}
    >
      <span className="font-mono tabular-nums">{completionLabel(completion)}</span>
      {showCount && !noPlan && completion.total > 0 && (
        <span className="text-muted-foreground">{completionCount(completion)}</span>
      )}
      {!noPlan && (
        <span aria-hidden="true" className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
          <span className="block h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
        </span>
      )}
    </span>
  )
}
