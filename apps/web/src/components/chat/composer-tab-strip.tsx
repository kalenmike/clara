import { Fragment } from 'react'
import { useNavigate } from 'react-router'

import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import { Button } from '@clara/ui/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@clara/ui/components/select'
import { Separator } from '@clara/ui/components/separator'
import { Tabs, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { Text } from '@clara/ui/components/typography'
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
} from '@phosphor-icons/react'

export function ComposerTabStrip({
  tabs,
  mode,
  currentThreadID,
  selectedThreadID,
  onSelect,
  onClose,
  onToggleExpand,
  onToggleCollapse,
}: {
  tabs: readonly ComposerTab[]
  mode: ComposerMode
  currentThreadID: string | undefined
  selectedThreadID: string | null
  onSelect: (threadID: string) => void
  onClose: (threadID: string) => void
  onToggleExpand: () => void
  onToggleCollapse: () => void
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
        <Tabs
          value={selectedThreadID ?? ''}
          onValueChange={onSelect}
          activationMode="manual"
          className="contents"
        >
          <TabsList
            aria-label="Open composer threads"
            separators={false}
            className="h-auto! min-w-0 flex-1 justify-start gap-0 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {tabs.map((tab, index) => {
              const previous = tabs[index - 1]
              const selected = tab.threadID === selectedThreadID
              const previousSelected = previous?.threadID === selectedThreadID
              return (
                <Fragment key={tab.threadID}>
                  {previous && !selected && !previousSelected ? (
                    <span className="flex h-4 shrink-0 self-center">
                      <Separator orientation="vertical" className="h-full" />
                    </span>
                  ) : null}
                  <ComposerTabButton
                    tab={tab}
                    current={tab.threadID === currentThreadID}
                    onClose={onClose}
                  />
                </Fragment>
              )
            })}
          </TabsList>
        </Tabs>
      ) : (
        <ComposerTabSelector
          tabs={tabs}
          currentThreadID={currentThreadID}
          selectedThreadID={selectedThreadID}
          onSelect={onSelect}
          onClose={onClose}
        />
      )}

      <div className="flex h-4 shrink-0 self-center max-md:h-5">
        <Separator orientation="vertical" className="h-full" />
      </div>
      <div className="flex shrink-0 items-center gap-0.5 px-1.5 py-1">
        {!fullscreen && (
          <>
            <MessageNavSlot />
            <ChatToolsSlot />
          </>
        )}
        {!isDesktop && (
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
    <Text
      as="span"
      variant="micro"
      weight="semibold"
      className={cn(
        'flex h-4 min-w-4 shrink-0 items-center justify-center rounded-control px-1 text-white',
        ATTENTION_TONE[kind].bg
      )}
      title={count === 1 ? '1 request waiting' : `${count} requests waiting`}
    >
      {count > 9 ? '9+' : count}
    </Text>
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
      <Text as="span" variant="caption" weight="medium" className="min-w-0 truncate">
        {meta.title}
      </Text>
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
          className="h-10 min-w-0 flex-1 justify-between border-border bg-background px-2"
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
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => navigate(returnPath)}
              className="shrink-0 rounded-control p-2 text-muted-foreground outline-none hover:state-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Go to ${meta.title}`}
            >
              <ArrowBendUpLeftIcon className="size-4" />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onClose(selectedTab.threadID)}
            className="shrink-0 rounded-control p-2 text-muted-foreground outline-none hover:state-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Close ${meta.title}`}
          >
            <XIcon className="size-4" />
          </Button>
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
  onClose,
}: {
  tab: ComposerTab
  current: boolean
  onClose: (threadID: string) => void
}) {
  const navigate = useNavigate()
  const { title, status, unread, requestCount, requestKind } = useComposerTabMeta(tab)
  const returnPath = composerReturnPath(tab)

  return (
    <div className="flex min-w-0 max-w-56 shrink-0 items-center gap-0.5">
      <TabsTrigger
        value={tab.threadID}
        aria-controls={undefined}
        icon={<ThreadStatusIcon status={status} unread={unread} />}
        title={title}
        className={cn(
          'h-auto min-w-0 flex-1 justify-start gap-1.5 px-2 py-1.5 font-normal',
          current && 'text-foreground'
        )}
      >
        <Text as="span" variant="caption" weight="medium" className="min-w-0 truncate">
          {title}
        </Text>
        <ComposerTabRequestBadge count={requestCount} kind={requestKind} />
      </TabsTrigger>

      {!current && (
        <>
          {returnPath && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => navigate(returnPath)}
                  className="h-auto w-auto shrink-0 rounded-control p-1 text-muted-foreground outline-none hover:state-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:p-2"
                  aria-label={`Go to ${title}`}
                >
                  <ArrowBendUpLeftIcon className="size-3 max-md:size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Go to {title}</TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => onClose(tab.threadID)}
                className="mr-0.5 h-auto w-auto shrink-0 rounded-control p-1 text-muted-foreground outline-none hover:state-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:p-2"
                aria-label={`Close ${title}`}
              >
                <XIcon className="size-3 max-md:size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Close {title}</TooltipContent>
          </Tooltip>
        </>
      )}
    </div>
  )
}
