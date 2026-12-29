import type { ReactNode } from 'react'
import { GitBranchIcon } from '@phosphor-icons/react'
import { formatCount } from '@/lib/format'
import { Text } from '@clara/ui/components/typography'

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
        <Text variant="caption" weight="medium">
          {title}
        </Text>
        <Text variant="micro" tone="muted" className="break-words">
          {description}
        </Text>
      </div>
      {action}
    </div>
  )
}

/** Added and removed line counts, leaving out a zero side. */
export function Churn({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <Text as="span" variant="micro" font="mono" className="flex shrink-0 gap-1.5">
      {additions > 0 && (
        <Text as="span" variant="inherit" className="text-emerald-600 dark:text-emerald-400">
          +{formatCount(additions)}
        </Text>
      )}
      {deletions > 0 && (
        <Text as="span" variant="inherit" className="text-rose-600 dark:text-rose-400">
          −{formatCount(deletions)}
        </Text>
      )}
    </Text>
  )
}
