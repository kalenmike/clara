import { Braces, Cpu, Pi, Sparkles, type LucideIcon } from 'lucide-react'
import { isHarnessKind, type HarnessKind } from '@clara/shared-types'
import { cn } from '@clara/ui/lib/utils'

const HARNESS_ICONS: Record<HarnessKind, LucideIcon> = {
  opencode: Braces,
  claude: Sparkles,
  pi: Pi,
}

/**
 * A stable mark for one harness kind. It stays the same in the harness picker
 * and beside every model that belongs to that harness.
 */
export function HarnessIcon({
  kind,
  className,
}: {
  kind: string | undefined
  className?: string
}) {
  const Icon = isHarnessKind(kind) ? HARNESS_ICONS[kind] : Cpu
  return <Icon aria-hidden="true" className={cn('size-3.5', className)} />
}
