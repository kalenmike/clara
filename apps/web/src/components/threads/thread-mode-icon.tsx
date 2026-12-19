import type { ClaraThreadModeKind } from '@clara/api-contract'
import { ClipboardTextIcon, LightningIcon, SlidersHorizontalIcon } from '@phosphor-icons/react'
import { cn } from '@clara/ui/lib/utils'

/** The shared mode glyph: Plan clipboard, Act lightning bolt, custom sliders. */
export function ThreadModeIcon({
  kind,
  className,
}: {
  kind: ClaraThreadModeKind
  className?: string
}) {
  const Icon =
    kind === 'plan' ? ClipboardTextIcon : kind === 'act' ? LightningIcon : SlidersHorizontalIcon

  return <Icon aria-hidden="true" className={cn(className, kind === 'act' && 'text-primary/80')} />
}
