import type { ClaraThreadMessage } from '@clara/api-contract'
import { PermissionCard } from '@/components/chat/permission-card'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { Button } from '@clara/ui/components/button'
import { usePermissionQueue } from '@/features/chat/use-permission-queue'
import type { Verbosity } from '@/features/chat/verbosity'
import { usePendingPermissions } from '@/features/chat/use-permissions'
import { cn } from '@clara/ui/lib/utils'
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'

export function PermissionPanel({
  threadID,
  directory,
  harnessID,
  messages,
  verbosity,
}: {
  threadID: string
  directory: string | undefined
  /** The thread's harness, so approvals are read from the right one. */
  harnessID?: string
  messages: ClaraThreadMessage[]
  verbosity: Verbosity
}) {
  const permissionsQuery = usePendingPermissions(directory, harnessID)
  const requests = (permissionsQuery.data ?? []).filter((request) => request.threadID === threadID)
  const queue = usePermissionQueue(threadID, requests)
  if (!queue.request) return null

  return (
    <div data-rain="none" className="shrink-0 border-b bg-violet-500/5 p-2 md:p-3">
      <div className={cn(THREAD_COLUMN, 'flex items-center gap-1')}>
        {queue.total > 1 && (
          <div className="flex w-7 shrink-0 justify-center max-md:w-11">
            {queue.hasPrevious && (
              <PermissionArrow direction="previous" onClick={queue.selectPrevious} />
            )}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <PermissionCard
            request={queue.request}
            position={queue.index + 1}
            total={queue.total}
            pendingDecision={queue.pendingDecision}
            messages={messages}
            verbosity={verbosity}
            onReply={(decision) => void queue.answer(decision)}
          />
        </div>
        {queue.total > 1 && (
          <div className="flex w-7 shrink-0 justify-center max-md:w-11">
            {queue.hasNext && <PermissionArrow direction="next" onClick={queue.selectNext} />}
          </div>
        )}
      </div>
    </div>
  )
}

function PermissionArrow({
  direction,
  onClick,
}: {
  direction: 'previous' | 'next'
  onClick: () => void
}) {
  const previous = direction === 'previous'
  const label = previous ? 'Previous permission' : 'Next permission'
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={onClick}
      title={label}
      className="max-md:size-11"
    >
      {previous ? (
        <CaretLeftIcon aria-hidden="true" className="size-4 max-md:size-5" />
      ) : (
        <CaretRightIcon aria-hidden="true" className="size-4 max-md:size-5" />
      )}
      <span className="sr-only">{label}</span>
    </Button>
  )
}
