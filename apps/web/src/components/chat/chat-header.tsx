import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { toast } from 'sonner'
import type { ClaraThread } from '@clara/api-contract'
import { useAppHeaderSlot } from '@/components/layout/app-header-slot'
import { useSidePanelWidthState } from '@/components/layout/side-panel-width'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { Input } from '@clara/ui/components/input'
import { Separator } from '@clara/ui/components/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { DeleteThreadDialog } from '@/components/threads/delete-thread-dialog'
import { MoveThreadDialog } from '@/components/chat/move-thread-dialog'
import { ThreadCaseLink } from '@/components/chat/thread-case-link'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { ThreadParentLink } from '@/components/chat/thread-parent-link'
import { ThreadStopButton } from '@/components/chat/thread-stop-button'
import { useCompactThread } from '@/features/chat/use-chat'
import { useChatToolsSlot } from '@/features/chat/composer-header-slot'
import { useCasesEnabled } from '@/features/cases/use-cases'
import { useSpace } from '@/features/spaces/use-spaces'
import { usePendingArchives } from '@/features/threads/pending-archive'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { useArchiveThreads } from '@/features/threads/use-archive-threads'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import {
  useDeleteThread,
  useReopenThread,
  useRenameThread,
  useSnoozeThread,
} from '@/features/threads/use-threads'
import { VERBOSITY_OPTIONS, type Verbosity, type VerbosityLevel } from '@/features/chat/verbosity'
import { useMediaQuery } from '@/hooks/use-media-query'
import { cn } from '@clara/ui/lib/utils'
import {
  ArchiveBoxIcon,
  ArchiveIcon,
  CaretUpDownIcon,
  CopyIcon,
  DotsThreeOutlineIcon,
  FolderOpenIcon,
  MagnifyingGlassIcon,
  PencilIcon,
  TrashIcon,
  AlarmIcon,
  BellSlashIcon,
  ArrowsInLineVerticalIcon,
  GitForkIcon,
  SidebarSimpleIcon,
  SlidersHorizontalIcon,
} from '@phosphor-icons/react'

export function ChatHeader({
  thread,
  spaceID,
  active,
  onStopped,
  infoOpen,
  onToggleInfo,
  onFork,
  forkPending,
  onFind,
  canFind,
  onOpenRecords,
  onDeleted,
  allCollapsed,
  canToggleAll,
  onToggleAll,
  verbosity,
  onSetVerbosity,
}: {
  thread: ClaraThread | undefined
  spaceID: string | undefined
  /** The thread's own run is live, so the stop button interrupts it. */
  active: boolean
  onStopped?: () => void
  infoOpen: boolean
  onToggleInfo: () => void
  onFork: () => void
  forkPending: boolean
  onFind: (opener?: HTMLElement | null) => void
  canFind: boolean
  /** Open the read-only retained log, including superseded records. */
  onOpenRecords?: () => void
  onDeleted: (thread: ClaraThread) => void
  allCollapsed: boolean
  canToggleAll: boolean
  onToggleAll: () => void
  verbosity: Verbosity
  onSetVerbosity: (level: VerbosityLevel, enabled: boolean) => void
}) {
  const [renameOpen, setRenameOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<ClaraThread | null>(null)
  const [title, setTitle] = useState(thread?.title ?? '')
  const moreActionsRef = useRef<HTMLButtonElement>(null)
  const spaceQuery = useSpace(spaceID)
  const compact = useCompactThread(thread?.id ?? '')
  const rename = useRenameThread(thread?.id ?? '')
  const archive = useArchiveThreads()
  const reopen = useReopenThread()
  const snooze = useSnoozeThread()
  const remove = useDeleteThread()
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const headerSlot = useAppHeaderSlot()
  const sidePanel = useSidePanelWidthState()
  const chatToolsSlot = useChatToolsSlot()
  const casesEnabled = useCasesEnabled()

  const archived = thread != null && isArchivedThread(thread)
  const archiving = usePendingArchives().has(thread?.id ?? '')
  const snoozed = thread != null && isSnoozedThread(thread)
  const findShortcut =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform)
      ? '⌘F'
      : 'Ctrl+F'

  const toggleSnooze = () => {
    if (!thread) return
    snooze.mutate(
      { thread, snoozed: !snoozed },
      {
        onSuccess: () => toast.success(snoozed ? `Thread unsnoozed` : `Thread snoozed`),
        onError: () =>
          toast.error(snoozed ? `Could not unsnooze the thread` : `Could not snooze the thread`),
      }
    )
  }

  const reopenThread = () => {
    if (!thread) return
    reopen.mutate(
      { thread },
      {
        onSuccess: () => toast.success(`Thread reopened`),
        onError: () => toast.error(`Could not reopen the thread`),
      }
    )
  }

  const copyID = async () => {
    if (!thread) return
    await navigator.clipboard.writeText(thread.id)
  }

  const deleteThread = () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    remove.mutate(target.id, {
      onSuccess: () => onDeleted(target),
      onError: () => toast.error(`Could not delete the thread`),
    })
  }

  const chatTools = (
    <div role="group" aria-label="Thread display" className="flex items-center">
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className={cn(
                  'max-md:size-11',
                  (verbosity.activity || verbosity.debug) && 'bg-accent'
                )}
              >
                <SlidersHorizontalIcon className="size-3.5 max-md:size-5" />
                <span className="sr-only">Verbosity</span>
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Verbosity</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuLabel>Verbosity</DropdownMenuLabel>
          {VERBOSITY_OPTIONS.map((option) => (
            <DropdownMenuCheckboxItem
              key={option.id}
              checked={verbosity[option.id]}
              onCheckedChange={(checked) => onSetVerbosity(option.id, checked === true)}
            >
              <span className="flex min-w-0 flex-col">
                <span>{option.label}</span>
                <span className="text-[10px] text-muted-foreground">{option.description}</span>
              </span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        variant="ghost"
        size="icon-sm"
        onClick={onToggleAll}
        disabled={!canToggleAll}
        aria-pressed={allCollapsed}
        title={allCollapsed ? 'Expand all messages' : 'Collapse all messages'}
        className="max-md:size-11"
      >
        {allCollapsed ? (
          <CaretUpDownIcon className="size-3.5 max-md:size-5" />
        ) : (
          <ArrowsInLineVerticalIcon className="size-3.5 max-md:size-5" />
        )}
        <span className="sr-only">
          {allCollapsed ? 'Expand all messages' : 'Collapse all messages'}
        </span>
      </Button>

      <Separator orientation="vertical" className="mx-1 h-4 max-md:h-5" />
    </div>
  )

  const moreMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={moreActionsRef} variant="ghost" size="icon" className="size-8 max-md:size-11">
          <DotsThreeOutlineIcon className="size-4 max-md:size-5" />
          <span className="sr-only">More actions</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto max-w-72">
        <DropdownMenuItem
          onSelect={() => onFind(moreActionsRef.current)}
          disabled={!canFind}
          aria-keyshortcuts="Control+F Meta+F"
        >
          <MagnifyingGlassIcon className="size-3.5" /> Find in thread…
          <span className="ml-auto pl-4 text-[11px] text-muted-foreground">{findShortcut}</span>
        </DropdownMenuItem>
        {onOpenRecords && (
          <DropdownMenuItem onSelect={onOpenRecords}>
            <ArchiveBoxIcon className="size-3.5" /> Retained records…
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={copyID}>
          <CopyIcon className="size-3.5" /> Copy thread ID
        </DropdownMenuItem>
        {thread && (
          <DropdownMenuItem onSelect={() => setMoveOpen(true)}>
            <FolderOpenIcon className="size-3.5" /> Move location…
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onFork} disabled={forkPending}>
          <GitForkIcon className="size-3.5" /> Fork thread
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => compact.mutate()}>
          <SidebarSimpleIcon className="size-3.5" /> Compact context
        </DropdownMenuItem>
        {thread && !archived && (
          <DropdownMenuItem onSelect={toggleSnooze} disabled={snooze.isPending}>
            {snoozed ? <BellSlashIcon className="size-3.5" /> : <AlarmIcon className="size-3.5" />}
            {snoozed ? 'Remove from Snoozed' : `Snooze thread`}
          </DropdownMenuItem>
        )}
        {archived ? (
          <DropdownMenuItem onSelect={reopenThread} disabled={reopen.isPending || archiving}>
            <ArchiveIcon className="size-3.5" /> Reopen thread
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => thread && archive.mutate([thread])}>
            <ArchiveIcon className="size-3.5" /> Archive thread
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => thread && setDeleteTarget(thread)}
          className="text-destructive"
        >
          <TrashIcon className="size-3.5" /> Delete thread
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const panelToggle = (
    <Button
      variant="ghost"
      size="icon"
      onClick={onToggleInfo}
      className={cn('size-8 max-md:size-11', infoOpen && 'bg-accent')}
    >
      <SidebarSimpleIcon className="size-4 max-md:size-5" />
      <span className="sr-only">Toggle side panel</span>
    </Button>
  )

  const panelActionsNode =
    isDesktop && sidePanel?.docked ? (headerSlot?.panelActionsNode ?? null) : null

  if (!headerSlot?.node) return null

  return (
    <>
      {chatToolsSlot?.node && createPortal(chatTools, chatToolsSlot.node)}
      {panelActionsNode != null && createPortal(panelToggle, panelActionsNode)}
      {createPortal(
        <div className="flex h-full min-w-0 flex-1 items-center">
          {/* Equal side gutters center the title over the transcript. The panel
              toggle lives in the right one so it stays at the header's edge. */}
          <div className="flex-1 basis-0 max-md:hidden" />
          <div className={cn(THREAD_COLUMN, 'flex min-w-0 items-center gap-1.5 md:px-4')}>
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setTitle(thread?.title ?? '')
                  setRenameOpen(true)
                }}
                className="flex min-w-0 items-center gap-1 text-left"
              >
                <span className="truncate text-sm font-medium">
                  {thread?.title || `Untitled thread`}
                </span>
                <PencilIcon className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity hover:opacity-100 md:opacity-0" />
              </button>
              {thread && (
                <ThreadStopButton
                  key={thread.id}
                  thread={thread}
                  active={active}
                  onStopped={onStopped}
                />
              )}
              <ThreadParentLink thread={thread} spaceID={spaceID} />
              {casesEnabled && thread?.caseID && <ThreadCaseLink caseID={thread.caseID} />}
            </div>
            {isDesktop && moreMenu}
          </div>
          <div className="flex flex-1 basis-0 justify-end max-md:hidden">
            {isDesktop && panelActionsNode == null && <div className="pr-4">{panelToggle}</div>}
          </div>

          {!isDesktop &&
            headerSlot.actionsNode != null &&
            createPortal(
              <>
                {moreMenu}
                {panelToggle}
              </>,
              headerSlot.actionsNode
            )}

          <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Rename thread</DialogTitle>
                <DialogDescription>Give this thread a short, searchable title.</DialogDescription>
              </DialogHeader>
              <Input value={title} onChange={(event) => setTitle(event.target.value)} />
              <DialogFooter>
                <Button
                  variant="outline"
                  className="max-md:h-11 max-md:px-4 max-md:text-sm"
                  onClick={() => setRenameOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  className="max-md:h-11 max-md:px-4 max-md:text-sm"
                  onClick={() =>
                    rename.mutate(title.trim(), { onSuccess: () => setRenameOpen(false) })
                  }
                  disabled={!title.trim() || rename.isPending}
                >
                  Save
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <MoveThreadDialog
            open={moveOpen}
            thread={thread ?? null}
            space={spaceQuery.space}
            loading={spaceQuery.isLoading}
            onOpenChange={setMoveOpen}
          />

          <DeleteThreadDialog
            open={deleteTarget != null}
            threads={deleteTarget ? [deleteTarget] : []}
            onOpenChange={(open) => {
              if (!open) setDeleteTarget(null)
            }}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={deleteThread}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              moreActionsRef.current?.focus()
            }}
          />
        </div>,
        headerSlot.node
      )}
    </>
  )
}
