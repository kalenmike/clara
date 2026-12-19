import type { ClaraHistoryThread } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { cn } from '@clara/ui/lib/utils'
import { historyThreadStatusLabel } from '@/features/history/history-threads'
import { SpinnerIcon } from '@phosphor-icons/react'

export function HistoryStatusBadge({
  status,
  className,
}: {
  status: ClaraHistoryThread['status']
  className?: string
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'gap-1 text-[10px]',
        status === 'pending' && 'text-sky-600 dark:text-sky-400',
        status === 'incomplete' && 'border-amber-500/50 text-amber-700 dark:text-amber-300',
        className
      )}
    >
      {status === 'pending' && <SpinnerIcon className="size-3 animate-spin" aria-hidden="true" />}
      {historyThreadStatusLabel(status)}
    </Badge>
  )
}
