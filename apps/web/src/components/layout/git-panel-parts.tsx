import type { ReactNode } from 'react'
import { GitBranchIcon } from '@phosphor-icons/react'
import { formatCount } from '@/lib/format'

export function GitPanelMessage({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-2 py-8 text-center">
      <GitBranchIcon className="size-5 text-muted-foreground" />
      <div className="space-y-1">
        <p className="text-[11px] font-medium">{title}</p>
        <p className="break-words text-[10px] text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  )
}

/** Added and removed line counts, leaving out a zero side. */
export function Churn({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="flex shrink-0 gap-1.5 font-mono text-[10px]">
      {additions > 0 && (
        <span className="text-emerald-600 dark:text-emerald-400">+{formatCount(additions)}</span>
      )}
      {deletions > 0 && (
        <span className="text-rose-600 dark:text-rose-400">−{formatCount(deletions)}</span>
      )}
    </span>
  )
}
