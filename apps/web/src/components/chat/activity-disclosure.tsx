import type { ComponentProps, ReactNode } from 'react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { cn } from '@clara/ui/lib/utils'
import { CaretRightIcon } from '@phosphor-icons/react'

/**
 * The quiet accordion shared by the agent's thinking and its tool calls: a
 * small muted line that opens onto content indented behind a left border.
 */
export function ActivityDisclosure({
  open,
  onOpenChange,
  label,
  className,
  children,
  ...trigger
}: Omit<ComponentProps<'button'>, 'type'> & {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: ReactNode
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="my-1">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className={cn(
            'thread-message-small flex items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-muted-foreground transition-colors hover:text-foreground',
            className
          )}
          {...trigger}
        >
          <CaretRightIcon
            className={cn('size-3 shrink-0 transition-transform', open && 'rotate-90')}
          />
          {label}
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="thread-message-small ml-5 border-l pl-3 leading-relaxed text-muted-foreground">
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
