import type { ComponentProps, ReactNode } from 'react'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Text } from '@clara/ui/components/typography'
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
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn(
            'thread-message-small flex h-auto items-center justify-start gap-1.5 rounded-control px-1.5 py-1 text-left font-normal text-muted-foreground transition-colors hover:bg-none! hover:text-foreground aria-expanded:bg-none!',
            className
          )}
          {...trigger}
        >
          <CaretRightIcon
            className={cn('size-3 shrink-0 transition-transform', open && 'rotate-90')}
          />
          {label}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <Text
          as="div"
          variant="inherit"
          tone="muted"
          className="thread-message-small ml-5 border-l pl-3 leading-relaxed"
        >
          {children}
        </Text>
      </CollapsibleContent>
    </Collapsible>
  )
}
