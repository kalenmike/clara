import type { ReactNode } from 'react'
import { PlusIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { SidebarSection } from '@clara/ui/patterns/sidebar-section'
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
    <SidebarSection
      as="div"
      variant="group"
      open={open}
      onOpenChange={onOpenChange}
      metaClassName="ml-0"
      title={<span title={group.project?.canonical}>{group.label}</span>}
      meta={
        count > 0 ? (
          <Text
            as="span"
            size="micro"
            weight="medium"
            tone="muted"
            className="shrink-0 rounded-full bg-background/70 px-1.5 py-0.5 tabular-nums md:text-[9px]"
          >
            {count}
          </Text>
        ) : undefined
      }
      actions={
        canAdd ? (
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
        ) : undefined
      }
    >
      {children}
    </SidebarSection>
  )
}
