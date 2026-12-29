import type { ReactNode } from 'react'
import { CaretRightIcon, PlusIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { cn } from '@clara/ui/lib/utils'
import { Text } from '@clara/ui/components/typography'
import type { ThreadProjectGroup } from '@/features/threads/thread-project-groups'

/**
 * One project's collapsible heading and rows inside a mailbox section. The
 * heading is a full-width row so it reads as a group boundary, while the Inbox
 * heading carries a New thread action.
 */
export function SidebarProjectGroup({
  group,
  open,
  onOpenChange,
  showAdd,
  addDisabled,
  onAddThread,
  children,
}: {
  group: ThreadProjectGroup
  open: boolean
  onOpenChange: (open: boolean) => void
  showAdd: boolean
  addDisabled: boolean
  onAddThread: () => void
  children: ReactNode
}) {
  const count = group.threads.length
  const canAdd = showAdd && group.project !== null

  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <div
        className="flex items-center rounded-md bg-sidebar-accent/80 pr-2.5 shadow-xs ring-1 ring-sidebar-border/70 ring-inset transition-colors hover:state-hover md:pr-2"
        data-slot="sidebar-project-group"
      >
        <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-2 pl-2.5 pr-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:py-1.5 md:pl-2">
          <CaretRightIcon
            aria-hidden="true"
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform md:size-3',
              open && 'rotate-90'
            )}
          />
          <Text
            as="span"
            size="tiny"
            weight="semibold"
            className="min-w-0 truncate text-foreground"
            title={group.project?.canonical}
          >
            {group.label}
          </Text>
          {count > 0 && (
            <Text
              as="span"
              size="micro"
              weight="medium"
              tone="muted"
              className="shrink-0 rounded-full bg-background/70 px-1.5 py-0.5 tabular-nums md:text-[9px]"
            >
              {count}
            </Text>
          )}
        </CollapsibleTrigger>
        {canAdd && (
          <span className="flex w-2 shrink-0 items-center justify-center">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="size-6 shrink-0 md:size-5"
              disabled={addDisabled}
              onClick={onAddThread}
              aria-label={`New thread in ${group.label}`}
              title={
                addDisabled
                  ? `No online location for ${group.label}`
                  : `New thread in ${group.label}`
              }
            >
              <PlusIcon className="size-3.5 md:size-3" />
            </Button>
          </span>
        )}
      </div>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}
