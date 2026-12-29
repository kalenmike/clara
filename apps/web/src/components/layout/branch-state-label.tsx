import type { ComponentProps } from 'react'
import type { ClaraVcsSummary } from '@clara/api-contract'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { CheckIcon, XIcon } from '@phosphor-icons/react'
import { branchState } from '@/features/git/branch-state'

/** Whether a directory's work is in its base branch; nothing when unknown. */
export function BranchStateLabel({
  summary,
  className,
  size = 'inherit',
  weight = 'normal',
}: {
  summary: ClaraVcsSummary
  className?: string
  size?: ComponentProps<typeof Text>['size']
  weight?: ComponentProps<typeof Text>['weight']
}) {
  const { kind, label } = branchState(summary)
  if (kind === 'unknown') return null
  const Icon = kind === 'landed' ? CheckIcon : XIcon
  return (
    <Text
      as="span"
      size={size}
      weight={weight}
      className={cn(
        'inline-flex shrink-0 items-center gap-1',
        kind === 'landed' ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive',
        className
      )}
    >
      <Icon className="size-3" weight="bold" aria-hidden />
      {label}
    </Text>
  )
}
