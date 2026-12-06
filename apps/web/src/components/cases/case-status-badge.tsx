import type { ClaraCaseStatus } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { caseStatusLabel } from '@/features/cases/case-presentation'
import { cn } from '@clara/ui/lib/utils'

const VARIANTS: Record<ClaraCaseStatus, 'default' | 'secondary' | 'outline'> = {
  active: 'default',
  draft: 'secondary',
  closed: 'outline',
}

export function CaseStatusBadge({
  status,
  className,
}: {
  status: ClaraCaseStatus
  className?: string
}) {
  return (
    <Badge variant={VARIANTS[status]} className={cn('text-[10px]', className)}>
      {caseStatusLabel(status)}
    </Badge>
  )
}
