import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlarmClock,
  AlarmClockOff,
  Archive,
  ArchiveRestore,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  GitFork,
  MoreHorizontal,
  PanelRight,
  Pencil,
  SlidersHorizontal,
  Square,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import type { ClaraSession } from '@clara/api-contract'
import { useAppHeaderSlot } from '@/components/layout/app-header-slot'
import { useMobileActions } from '@/components/layout/mobile-actions'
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
import { DeleteSessionDialog } from '@/components/sessions/delete-session-dialog'
import { useCompactSession, useInterruptSession } from '@/features/chat/use-chat'
import { useChatToolsSlot } from '@/features/chat/composer-header-slot'
import { isArchivedSession } from '@/features/sessions/session-archive'
import { isSnoozedSession } from '@/features/sessions/session-snooze'
import {
  useArchiveSession,
  useDeleteSession,
  useReopenSession,
  useRenameSession,
  useSnoozeSession,
} from '@/features/sessions/use-sessions'
import { useSessionWording } from '@/features/sessions/use-wording'
import { VERBOSITY_OPTIONS, type Verbosity, type VerbosityLevel } from '@/features/chat/verbosity'
import { useMediaQuery } from '@/hooks/use-media-query'
import type { ChatSnapshot } from '@clara/sdk'
import { cn } from '@clara/ui/lib/utils'

export function ChatHeader({
  session,
  snapshot,
  harnessLabel,
  infoOpen,
  onToggleInfo,
  onFork,
  forkPending,
  onDeleted,
  allCollapsed,
  canToggleAll,
  onToggleAll,
  verbosity,
  onSetVerbosity,
  onStopped,
}: {
  session: ClaraSession | undefined
  snapshot: ChatSnapshot
  harnessLabel?: string
  infoOpen: boolean
  onToggleInfo: () => void
  onFork: () => void
  forkPending: boolean
  onDeleted: () => void
  allCollapsed: boolean
  canToggleAll: boolean
  onToggleAll: () => void
  verbosity: Verbosity
  onSetVerbosity: (level: VerbosityLevel, enabled: boolean) => void
  /** Called after the stop request is accepted, to offer the last prompt for editing. */
  onStopped?: () => void
}) {
  const [renameOpen, setRenameOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<ClaraSession | null>(null)
  const [title, setTitle] = useState(session?.title ?? '')
  const moreActionsRef = useRef<HTMLButtonElement>(null)
  const interrupt = useInterruptSession(session?.id ?? '')
  const compact = useCompactSession(session?.id ?? '')
  const rename = useRenameSession(session?.id ?? '')
  const archive = useArchiveSession(session?.id ?? '')
  const reopen = useReopenSession()
  const snooze = useSnoozeSession()
  const remove = useDeleteSession()
  const { singular, lowerSingular } = useSessionWording()
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const mobileActions = useMobileActions()
  const headerSlot = useAppHeaderSlot()
  const chatToolsSlot = useChatToolsSlot()

  const busy = snapshot.status.type !== 'idle'
  const archived = session != null && isArchivedSession(session)
  const snoozed = session != null && isSnoozedSession(session)

  const toggleSnooze = () => {
    if (!session) return
    snooze.mutate(
      { session, snoozed: !snoozed },
      {
        onSuccess: () => toast.success(snoozed ? `${singular} unsnoozed` : `${singular} snoozed`),
        onError: () =>
          toast.error(
            snoozed
              ? `Could not unsnooze the ${lowerSingular}`
              : `Could not snooze the ${lowerSingular}`
          ),
      }
    )
  }

  const reopenSession = () => {
    if (!session) return
    reopen.mutate(
      { session },
      {
        onSuccess: () => toast.success(`${singular} reopened`),
        onError: () => toast.error(`Could not reopen the ${lowerSingular}`),
      }
    )
  }

  const copyID = async () => {
    if (!session) return
    await navigator.clipboard.writeText(session.id)
  }

  const deleteSession = () => {
    if (!deleteTarget) return
    remove.mutate(deleteTarget.id, {
      onSuccess: () => {
        setDeleteTarget(null)
        onDeleted()
      },
      onError: () => {
        setDeleteTarget(null)
        toast.error(`Could not delete the ${lowerSingular}`)
      },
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
                <SlidersHorizontal className="size-3.5 max-md:size-5" />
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
              onSelect={(event) => event.preventDefault()}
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
          <ChevronsUpDown className="size-3.5 max-md:size-5" />
        ) : (
          <ChevronsDownUp className="size-3.5 max-md:size-5" />
        )}
        <span className="sr-only">
          {allCollapsed ? 'Expand all messages' : 'Collapse all messages'}
        </span>
      </Button>

      <Separator orientation="vertical" className="mx-1 h-4 max-md:h-5" />
    </div>
  )

  const actions = (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={moreActionsRef}
            variant="ghost"
            size="icon"
            className="size-8 max-md:size-11"
          >
            <MoreHorizontal className="size-4 max-md:size-5" />
            <span className="sr-only">More actions</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={copyID}>
            <Copy className="size-3.5" /> Copy {lowerSingular} ID
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onFork} disabled={forkPending}>
            <GitFork className="size-3.5" /> Fork {lowerSingular}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => compact.mutate()}>
            <PanelRight className="size-3.5" /> Compact context
          </DropdownMenuItem>
          {session && !archived && (
            <DropdownMenuItem onSelect={toggleSnooze} disabled={snooze.isPending}>
              {snoozed ? (
                <AlarmClockOff className="size-3.5" />
              ) : (
                <AlarmClock className="size-3.5" />
              )}
              {snoozed ? 'Remove from Snoozed' : `Snooze ${lowerSingular}`}
            </DropdownMenuItem>
          )}
          {archived ? (
            <DropdownMenuItem onSelect={reopenSession} disabled={reopen.isPending}>
              <ArchiveRestore className="size-3.5" /> Reopen {lowerSingular}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => archive.mutate(true)}>
              <Archive className="size-3.5" /> Archive {lowerSingular}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => session && setDeleteTarget(session)}
            className="text-destructive"
          >
            <Trash2 className="size-3.5" /> Delete {lowerSingular}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        variant="ghost"
        size="icon"
        onClick={onToggleInfo}
        className={cn('size-8 max-md:size-11', infoOpen && 'bg-accent')}
      >
        <PanelRight className="size-4 max-md:size-5" />
        <span className="sr-only">Toggle side panel</span>
      </Button>
    </>
  )

  if (!headerSlot?.node) return null

  return (
    <>
      {chatToolsSlot?.node && createPortal(chatTools, chatToolsSlot.node)}
      {createPortal(
        <div className="flex h-full min-w-0 flex-1 items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setTitle(session?.title ?? '')
                  setRenameOpen(true)
                }}
                className="flex min-w-0 items-center gap-1 text-left"
              >
                <span className="truncate text-sm font-medium">
                  {session?.title || `Untitled ${lowerSingular}`}
                </span>
                <Pencil className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity hover:opacity-100 md:opacity-0" />
              </button>
              {busy && (
                <Button
                  variant="destructive"
                  size="icon-sm"
                  onClick={() => interrupt.mutate(undefined, { onSuccess: () => onStopped?.() })}
                  disabled={interrupt.isPending}
                  title="Stop run"
                  className="max-md:size-11"
                >
                  <Square className="size-3.5 max-md:size-5" />
                  <span className="sr-only">Stop run</span>
                </Button>
              )}
            </div>
            <div className="flex min-w-0 items-center gap-2 text-[10px] text-muted-foreground">
              <span className={cn('shrink-0', busy && 'text-emerald-500')}>
                {statusLabel(snapshot)}
              </span>
              <span className="truncate">
                {`· ${session?.agent ?? 'build'}${harnessLabel ? ` · ${harnessLabel}` : ''}`}
              </span>
            </div>
          </div>

          {isDesktop && actions}
          {!isDesktop && mobileActions.node != null && createPortal(actions, mobileActions.node)}

          <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Rename {lowerSingular}</DialogTitle>
                <DialogDescription>
                  Give this {lowerSingular} a short, searchable title.
                </DialogDescription>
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

          <DeleteSessionDialog
            open={deleteTarget != null}
            sessions={deleteTarget ? [deleteTarget] : []}
            deleting={remove.isPending}
            onOpenChange={(open) => {
              if (!open) setDeleteTarget(null)
            }}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={deleteSession}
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

function statusLabel(snapshot: ChatSnapshot): string {
  if (snapshot.status.type === 'busy') return 'busy'
  if (snapshot.status.type === 'retry') return `retry ${snapshot.status.attempt}`
  return 'idle'
}
