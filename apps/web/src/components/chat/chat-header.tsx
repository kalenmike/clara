import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { Input } from '@clara/ui/components/input'
import { Separator } from '@clara/ui/components/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { ThreadCaseLink } from '@/components/chat/thread-case-link'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { ThreadParentLink } from '@/components/chat/thread-parent-link'
import { ThreadRunControl } from '@/components/chat/thread-run-control'
import { MatrixRainToggle } from '@/components/start/matrix-rain-toggle'
import { useMatrixRain } from '@/features/background/use-matrix-rain'
import { useChatToolsSlot } from '@/features/chat/composer-header-slot'
import { useCasesEnabled } from '@/features/cases/use-cases'
import { useRenameThread } from '@/features/threads/use-threads'
import { VERBOSITY_OPTIONS, type Verbosity, type VerbosityLevel } from '@/features/chat/verbosity'
import { useMediaQuery } from '@/hooks/use-media-query'
import { primaryShortcutLabel } from '@/lib/keyboard'
import { cn } from '@clara/ui/lib/utils'
import {
  CaretUpDownIcon,
  MagnifyingGlassIcon,
  PencilIcon,
  ArrowsInLineVerticalIcon,
  SidebarSimpleIcon,
  SlidersHorizontalIcon,
  WindIcon,
} from '@phosphor-icons/react'

export function ChatHeader({
  thread,
  spaceID,
  active,
  onStopped,
  infoOpen,
  onToggleInfo,
  onFind,
  canFind,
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
  onFind: (opener?: HTMLElement | null) => void
  canFind: boolean
  allCollapsed: boolean
  canToggleAll: boolean
  onToggleAll: () => void
  verbosity: Verbosity
  onSetVerbosity: (level: VerbosityLevel, enabled: boolean) => void
}) {
  const [renameOpen, setRenameOpen] = useState(false)
  const [title, setTitle] = useState(thread?.title ?? '')
  const findRef = useRef<HTMLButtonElement>(null)
  const rename = useRenameThread(thread?.id ?? '')
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const headerSlot = useAppHeaderSlot()
  const sidePanel = useSidePanelWidthState()
  const chatToolsSlot = useChatToolsSlot()
  const matrixRain = useMatrixRain()
  const casesEnabled = useCasesEnabled()

  const findShortcut = primaryShortcutLabel('F')

  const findButton = (
    <Button
      ref={findRef}
      variant="ghost"
      size="icon-sm"
      onClick={() => onFind(findRef.current)}
      disabled={!canFind}
      aria-keyshortcuts="Control+F Meta+F"
      title={`Find in thread (${findShortcut})`}
      className="max-md:size-11"
    >
      <MagnifyingGlassIcon className="size-3.5 max-md:size-5" />
      <span className="sr-only">Find in thread</span>
    </Button>
  )

  const chatTools = (
    <div role="group" aria-label="Thread display" className="flex items-center">
      {isDesktop && findButton}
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
          {/* The phone bar has no room for another button. */}
          {!isDesktop && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={matrixRain.enabled}
                onCheckedChange={(checked) => matrixRain.setEnabled(checked === true)}
              >
                <WindIcon className="size-4" />
                Background animation
              </DropdownMenuCheckboxItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {isDesktop && (
        <MatrixRainToggle
          size="icon-sm"
          enabled={matrixRain.enabled}
          onEnabledChange={matrixRain.setEnabled}
        />
      )}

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
                <ThreadRunControl
                  key={thread.id}
                  thread={thread}
                  active={active}
                  onStopped={onStopped}
                />
              )}
              <ThreadParentLink thread={thread} spaceID={spaceID} />
              {casesEnabled && thread?.caseID && <ThreadCaseLink caseID={thread.caseID} />}
            </div>
          </div>
          <div className="flex flex-1 basis-0 justify-end max-md:hidden">
            {isDesktop && panelActionsNode == null && <div className="pr-4">{panelToggle}</div>}
          </div>

          {!isDesktop &&
            headerSlot.actionsNode != null &&
            createPortal(
              <>
                {findButton}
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
        </div>,
        headerSlot.node
      )}
    </>
  )
}
