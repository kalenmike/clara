import { PlusIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import type { ThreadProjectGroup } from '@/features/threads/thread-project-groups'

/**
 * The heading above one project's rows inside a mailbox section. The Inbox
 * heading carries a New thread action so a person can start work in that
 * project even while its group is empty.
 */
export function SidebarProjectGroupHeader({
  group,
  showAdd,
  addDisabled,
  onAddThread,
}: {
  group: ThreadProjectGroup
  showAdd: boolean
  addDisabled: boolean
  onAddThread: () => void
}) {
  const count = group.threads.length
  const canAdd = showAdd && group.project !== null

  return (
    <div
      className="flex min-h-6 items-center gap-1.5 px-2 pb-0.5 pt-1.5"
      data-slot="sidebar-project-group"
    >
      <span
        className="min-w-0 truncate text-[11px] font-medium text-foreground/80"
        title={group.project?.canonical}
      >
        {group.label}
      </span>
      {count > 0 && (
        <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted-foreground">
          {count}
        </span>
      )}
      {canAdd && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn('size-8 shrink-0 md:size-5', count === 0 && 'ml-auto')}
          disabled={addDisabled}
          onClick={onAddThread}
          aria-label={`New thread in ${group.label}`}
          title={
            addDisabled ? `No online location for ${group.label}` : `New thread in ${group.label}`
          }
        >
          <PlusIcon className="size-3.5 md:size-3" />
        </Button>
      )}
    </div>
  )
}
