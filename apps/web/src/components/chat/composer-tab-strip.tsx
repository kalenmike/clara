import { useNavigate } from 'react-router'

import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import { Button } from '@clara/ui/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@clara/ui/components/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { useComposerTabStatus } from '@/features/chat/use-composer-tab-status'
import type { ComposerMode } from '@/features/chat/composer-thread'
import { composerReturnPath, composerThreadTitle } from '@/features/chat/composer-thread'
import type { ComposerTab } from '@/features/chat/composer-tabs'
import type { AttentionKind } from '@/features/notifications/attention'
import { ATTENTION_TONE } from '@/features/notifications/attention-tone'
import { isThreadUnread } from '@/features/threads/thread-unread'
import { ChatToolsSlot, MessageNavSlot } from '@/features/chat/composer-header-slot'
import { useThreadForms } from '@/features/chat/use-forms'
import { useThread } from '@/features/threads/use-threads'
import { useMediaQuery } from '@/hooks/use-media-query'
import { cn } from '@clara/ui/lib/utils'
import {
  CaretDownIcon,
  CaretUpIcon,
  ArrowBendUpLeftIcon,
  XIcon,
  ArrowsOutIcon,
  ArrowsInIcon,
  PushPinIcon,
  PushPinSlashIcon,
} from '@phosphor-icons/react'

export function ComposerTabStrip({
  tabs,
  mode,
  autoHide,
  pinned,
  currentThreadID,
  selectedThreadID,
  onSelect,
  onClose,
  onToggleExpand,
  onToggleCollapse,
  onTogglePin,
}: {
  tabs: readonly ComposerTab[]
  mode: ComposerMode
  /** Auto-hide replaces the collapse chevron with a pin toggle. */
  autoHide: boolean
  pinned: boolean
  currentThreadID: string | undefined
  selectedThreadID: string | null
  onSelect: (threadID: string) => void
  onClose: (threadID: string) => void
  onToggleExpand: () => void
  onToggleCollapse: () => void
  onTogglePin: () => void
}) {
  const fullscreen = mode === 'maximized'
  const minimized = mode === 'minimized'
  const isDesktop = useMediaQuery('(min-width: 768px)')

  return (
    <div
      className={cn(
        'flex h-[var(--bottom-bar-height)] shrink-0 items-stretch border-b bg-popover text-popover-foreground',
        mode !== 'maximized' && 'border-t'
      )}
    >
      {isDesktop ? (
        <div
          role="tablist"
          aria-label="Open composer threads"
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((tab) => (
            <ComposerTabButton
              key={tab.threadID}
              tab={tab}
              current={tab.threadID === currentThreadID}
              selected={tab.threadID === selectedThreadID}
              onSelect={onSelect}
              onClose={onClose}
            />
          ))}
        </div>
      ) : (
        <ComposerTabSelector
          tabs={tabs}
          currentThreadID={currentThreadID}
          selectedThreadID={selectedThreadID}
          onSelect={onSelect}
          onClose={onClose}
        />
      )}

      <div className="flex shrink-0 items-center gap-0.5 border-l px-1.5 py-1">
        {!fullscreen && (
          <>
            <MessageNavSlot />
            <ChatToolsSlot />
          </>
        )}
        {autoHide ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className={cn('max-md:size-11', pinned && 'bg-accent text-accent-foreground')}
                onClick={onTogglePin}
                aria-pressed={pinned}
                aria-label={pinned ? 'Let the composer auto-hide' : 'Keep the composer open'}
              >
                {pinned ? (
                  <PushPinIcon className="size-3.5 max-md:size-5" />
                ) : (
                  <PushPinSlashIcon className="size-3.5 max-md:size-5" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{pinned ? 'Auto-hide' : 'Pin open'}</TooltipContent>
          </Tooltip>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="max-md:size-11"
                onClick={onToggleCollapse}
                aria-label={minimized ? 'Restore the composer' : 'Collapse the composer'}
              >
                {minimized ? (
                  <CaretUpIcon className="size-3.5 max-md:size-5" />
                ) : (
                  <CaretDownIcon className="size-3.5 max-md:size-5" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{minimized ? 'Restore' : 'Collapse'}</TooltipContent>
          </Tooltip>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="max-md:size-11"
              onClick={onToggleExpand}
              aria-label={fullscreen ? 'Dock the composer' : 'Expand composer'}
            >
              {fullscreen ? (
                <ArrowsInIcon className="size-3.5 max-md:size-5" />
              ) : (
                <ArrowsOutIcon className="size-3.5 max-md:size-5" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{fullscreen ? 'Return to the dock' : 'Expand'}</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}

function useComposerTabMeta(tab: ComposerTab) {
  const thread = useThread(tab.threadID).data
  const status = useComposerTabStatus(thread)
  const unread = thread ? isThreadUnread(thread) : false
  const formsQuery = useThreadForms(tab.threadID)
  const forms = formsQuery.data ?? []
  // The badge counts waiting question forms only. A ready plan already has its
  // own status mark, so it adds no number.
  const requestCount = forms.length
  const requestKind: AttentionKind | null = forms.length > 0 ? 'question' : null
  const title = composerThreadTitle(thread?.title)
  return { title, status, unread, requestCount, requestKind }
}

function ComposerTabRequestBadge({ count, kind }: { count: number; kind: AttentionKind | null }) {
  if (count === 0 || !kind) return null

  return (
    <span
      className={cn(
        'flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white',
        ATTENTION_TONE[kind].bg
      )}
      title={count === 1 ? '1 request waiting' : `${count} requests waiting`}
    >
      {count > 9 ? '9+' : count}
    </span>
  )
}

function ComposerTabLabel({
  meta,
  className,
}: {
  meta: ReturnType<typeof useComposerTabMeta>
  className?: string
}) {
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <ThreadStatusIcon status={meta.status} unread={meta.unread} />
      <span className="min-w-0 truncate text-xs font-medium">{meta.title}</span>
      <ComposerTabRequestBadge count={meta.requestCount} kind={meta.requestKind} />
    </span>
  )
}

function ComposerTabSelector({
  tabs,
  currentThreadID,
  selectedThreadID,
  onSelect,
  onClose,
}: {
  tabs: readonly ComposerTab[]
  currentThreadID: string | undefined
  selectedThreadID: string | null
  onSelect: (threadID: string) => void
  onClose: (threadID: string) => void
}) {
  const navigate = useNavigate()
  const selectedTab = tabs.find((tab) => tab.threadID === selectedThreadID) ?? tabs[0]
  const meta = useComposerTabMeta(selectedTab ?? { threadID: '' })
  const current = selectedTab?.threadID === currentThreadID
  const returnPath = selectedTab ? composerReturnPath(selectedTab) : null

  if (!selectedTab) return <div className="min-w-0 flex-1" />

  return (
    <div className="flex min-w-0 flex-1 items-center gap-0.5 px-1 py-1">
      <Select value={selectedTab.threadID} onValueChange={(threadID) => onSelect(threadID)}>
        <SelectTrigger
          size="sm"
          aria-label="Open composer threads"
          className="h-10 min-w-0 flex-1 justify-between border-border bg-background px-2 text-xs"
        >
          <ComposerTabLabel meta={meta} className="min-w-0 flex-1" />
        </SelectTrigger>
        <SelectContent position="popper" align="start" className="w-72 max-w-[calc(100vw-2rem)]">
          {tabs.map((tab) => (
            <ComposerTabOption key={tab.threadID} tab={tab} />
          ))}
        </SelectContent>
      </Select>

      {!current && (
        <>
          {returnPath && (
            <button
              type="button"
              onClick={() => navigate(returnPath)}
              className="shrink-0 rounded-md p-2 text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Go to ${meta.title}`}
            >
              <ArrowBendUpLeftIcon className="size-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onClose(selectedTab.threadID)}
            className="shrink-0 rounded-md p-2 text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Close ${meta.title}`}
          >
            <XIcon className="size-4" />
          </button>
        </>
      )}
    </div>
  )
}

function ComposerTabOption({ tab }: { tab: ComposerTab }) {
  const meta = useComposerTabMeta(tab)

  return (
    <SelectItem value={tab.threadID} className="py-2">
      <ComposerTabLabel meta={meta} />
    </SelectItem>
  )
}

function ComposerTabButton({
  tab,
  current,
  selected,
  onSelect,
  onClose,
}: {
  tab: ComposerTab
  current: boolean
  selected: boolean
  onSelect: (threadID: string) => void
  onClose: (threadID: string) => void
}) {
  const navigate = useNavigate()
  const { title, status, unread, requestCount, requestKind } = useComposerTabMeta(tab)
  const returnPath = composerReturnPath(tab)

  return (
    <div
      className={cn(
        'group flex min-w-0 max-w-56 shrink-0 items-center rounded-md border transition-colors',
        current
          ? 'border-border bg-accent text-accent-foreground'
          : selected
            ? 'border-primary/40 bg-accent/50'
            : 'border-transparent text-muted-foreground hover:bg-accent/40 hover:text-foreground'
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        onClick={() => onSelect(tab.threadID)}
        title={title}
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ThreadStatusIcon status={status} unread={unread} />
        <span className="min-w-0 truncate text-xs font-medium">{title}</span>
        <ComposerTabRequestBadge count={requestCount} kind={requestKind} />
      </button>

      {!current && (
        <>
          {returnPath && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => navigate(returnPath)}
                  className="shrink-0 rounded-md p-1 text-muted-foreground outline-none hover:bg-background/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:p-2"
                  aria-label={`Go to ${title}`}
                >
                  <ArrowBendUpLeftIcon className="size-3 max-md:size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Go to {title}</TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onClose(tab.threadID)}
                className="mr-0.5 shrink-0 rounded-md p-1 text-muted-foreground outline-none hover:bg-background/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:p-2"
                aria-label={`Close ${title}`}
              >
                <XIcon className="size-3 max-md:size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Close {title}</TooltipContent>
          </Tooltip>
        </>
      )}
    </div>
  )
}
