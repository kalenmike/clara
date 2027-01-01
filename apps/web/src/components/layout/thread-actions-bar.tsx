import { useRef, useState, type ReactNode } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import { DeleteThreadDialog } from '@/components/threads/delete-thread-dialog'
import { playDoneSound } from '@/features/notifications/sounds'
import { readNotificationSettings } from '@/features/notifications/settings'
import { showDeleteThreadFailureToast } from '@/features/threads/delete-thread-toast'
import { useDeleteThread } from '@/features/threads/use-threads'
import { useToggleThreadArchive } from '@/features/threads/use-toggle-thread-archive'
import { useToggleThreadSnooze } from '@/features/threads/use-toggle-thread-snooze'
import {
  AlarmIcon,
  ArchiveIcon,
  BellSlashIcon,
  GitForkIcon,
  TrashIcon,
} from '@phosphor-icons/react'

/**
 * Actions on the whole thread, pinned below every panel tab. A draft only
 * deletes, a working thread hides Snooze, and Archive leads at the far right.
 */
export function ThreadActionsBar({
  thread,
  draft,
  working,
  onFork,
  forkPending,
  onDeleted,
}: {
  thread: ClaraThread
  /** An empty draft can only be deleted. */
  draft: boolean
  /** Snooze waits until the active run has settled. */
  working: boolean
  onFork: () => void
  forkPending: boolean
  onDeleted: (thread: ClaraThread) => void
}) {
  const [deleteTarget, setDeleteTarget] = useState<ClaraThread | null>(null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const remove = useDeleteThread()
  const snooze = useToggleThreadSnooze(thread)
  // The chime waits for the archive itself, not the completion check before it.
  const archive = useToggleThreadArchive(thread, {
    onArchive: () => {
      const settings = readNotificationSettings()
      if (settings.uiSounds) playDoneSound(settings.volume)
    },
  })
  const toggleArchive = archive.toggle

  const confirmDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    // Awaited rather than passed to `mutate`, whose callbacks are dropped when
    // the panel closes or changes thread before the hub answers.
    try {
      await remove.mutateAsync(target.id)
    } catch (cause) {
      showDeleteThreadFailureToast(cause)
      return
    }
    onDeleted(target)
  }

  // A read-only sub-agent run lives and is deleted with its parent.
  if (thread.readOnly) return null

  return (
    <section
      aria-label="Thread actions"
      className="@container flex h-[var(--bottom-bar-height)] shrink-0 items-center border-t px-2"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {!draft && (
          <ActionButton icon={<GitForkIcon />} onClick={onFork} disabled={forkPending}>
            Fork
          </ActionButton>
        )}
        {!draft && !archive.archived && !working && (
          <ActionButton
            icon={snooze.snoozed ? <BellSlashIcon /> : <AlarmIcon />}
            onClick={snooze.toggle}
            disabled={snooze.pending}
          >
            {snooze.snoozed ? 'Unsnooze' : 'Snooze'}
          </ActionButton>
        )}
        <Button
          ref={deleteRef}
          variant="ghost"
          size="icon"
          onClick={() => setDeleteTarget(thread)}
          title="Delete thread"
          className={cn(
            'text-muted-foreground hover:text-destructive max-md:size-11',
            draft && 'ml-auto'
          )}
        >
          <TrashIcon className="size-3.5 max-md:size-5" />
          <span className="sr-only">Delete thread</span>
        </Button>
        {!draft && (
          <ActionButton
            variant="secondary"
            icon={<ArchiveIcon />}
            onClick={toggleArchive}
            disabled={archive.pending || archive.archiving}
            className="ml-auto"
          >
            {archive.archived ? 'Reopen' : 'Archive'}
          </ActionButton>
        )}
      </div>

      <DeleteThreadDialog
        open={deleteTarget != null}
        threads={deleteTarget ? [deleteTarget] : []}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          deleteRef.current?.focus()
        }}
      />
    </section>
  )
}

/** The icon gives way to the label when the panel is at its narrowest. */
function ActionButton({
  icon,
  children,
  onClick,
  disabled,
  variant = 'ghost',
  className,
}: {
  icon: ReactNode
  children: string
  onClick: () => void
  disabled?: boolean
  variant?: 'ghost' | 'secondary'
  className?: string
}) {
  return (
    <Button
      variant={variant}
      size="sm"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'h-8 px-2 max-md:h-11 max-md:px-2.5',
        variant === 'ghost' && 'text-muted-foreground hover:text-foreground',
        className
      )}
    >
      <span aria-hidden className="contents @max-[16rem]:hidden">
        {icon}
      </span>
      {children}
    </Button>
  )
}
