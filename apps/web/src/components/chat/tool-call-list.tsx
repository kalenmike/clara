import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'

import type { ClaraThreadMessage } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { HighlightedText } from '@/components/chat/highlighted-text'
import { ToolStatusIcon } from '@/components/chat/tool-status-icon'
import { useCodeTokens } from '@/components/code/use-code-tokens'
import {
  applyBackgroundWork,
  buildToolCalls,
  type ToolCall,
  type ToolCallTarget,
} from '@/features/chat/tool-calls'
import { TOOL_TONE_CLASSES, toolTone } from '@/features/chat/tool-tone'
import { formatDuration } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'

/** Distance from the end that still counts as reading the newest call. */
const FOLLOW_THRESHOLD = 24

/** The thread's commands and tool calls. Selecting one opens it in the transcript. */
export function ToolCallList({
  threadID,
  messages,
  backgroundToolIDs,
  onSelect,
}: {
  threadID: string
  messages: ClaraThreadMessage[]
  /** Calls whose background work still runs. */
  backgroundToolIDs: ReadonlySet<string>
  onSelect: (target: ToolCallTarget) => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [scrolled, setScrolled] = useState(false)
  const { calls: transcriptCalls, truncated } = useMemo(() => buildToolCalls(messages), [messages])
  const calls = useMemo(
    () => applyBackgroundWork(transcriptCalls, backgroundToolIDs),
    [backgroundToolIDs, transcriptCalls]
  )

  useEffect(() => {
    follow.current = true
  }, [threadID])

  // Keep the newest call in view until the reader scrolls up.
  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    if (follow.current) element.scrollTop = element.scrollHeight
    setScrolled(element.scrollTop > 0)
  }, [calls, threadID])

  const onScroll = () => {
    const element = scrollRef.current
    if (!element) return
    setScrolled(element.scrollTop > 0)
    follow.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < FOLLOW_THRESHOLD
  }

  return (
    <div className="relative">
      {/* A hairline and faint shadow under the header while calls are scrolled beneath it. */}
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 z-10 h-1.5 border-t border-border/60 bg-gradient-to-b from-black/4 to-transparent transition-opacity duration-200 motion-reduce:transition-none dark:from-black/20',
          scrolled ? 'opacity-100' : 'opacity-0'
        )}
      />
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="max-h-64 overflow-y-auto px-1.5 pb-2 [scrollbar-gutter:stable] [scrollbar-width:thin]"
      >
        {truncated && (
          <Text as="div" variant="caption" tone="muted" className="px-1.5 py-1">
            Earlier tool calls are not shown.
          </Text>
        )}
        {calls.length === 0 ? (
          <Text as="div" variant="caption" tone="muted" className="px-1.5 py-2">
            No tool calls yet.
          </Text>
        ) : (
          calls.map((call) => (
            <ToolCallRow
              key={call.id}
              call={call}
              onSelect={() => onSelect({ messageID: call.messageID, toolID: call.toolID })}
            />
          ))
        )}
      </div>
    </div>
  )
}

/** Status icon, call, and time on one line, with the description below. */
export function ToolCallRow({ call, onSelect }: { call: ToolCall; onSelect: () => void }) {
  const status = statusLine(call)
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={onSelect}
      title="Click to open in messages"
      className="block h-auto w-full rounded-control px-1.5 py-1 text-left font-normal outline-none transition-colors hover:state-hover focus-visible:ring-1 focus-visible:ring-ring max-md:py-2.5"
    >
      <span className="flex items-center gap-1.5">
        <span className={cn('flex shrink-0', statusTone(call.status))}>
          <ToolStatusIcon status={iconStatus(call.status)} />
        </span>
        <Text as="span" variant="inherit" font="mono" className="min-w-0 flex-1 truncate">
          {call.toolName === undefined ? (
            <>
              <span className="text-muted-foreground select-none">$ </span>
              <CommandLabel command={call.label} />
            </>
          ) : (
            <>
              <span className={TOOL_TONE_CLASSES[toolTone(call.toolName)]}>{call.toolName}</span>
              <span className="text-muted-foreground">
                {call.label.slice(call.toolName.length)}
              </span>
            </>
          )}
        </Text>
        {status && (
          <Text
            as="span"
            variant="micro"
            className={cn('shrink-0 tabular-nums', statusTone(call.status))}
          >
            {status}
          </Text>
        )}
      </span>
      {call.description && (
        <span className="block truncate pl-4.5 text-muted-foreground">{call.description}</span>
      )}
    </Button>
  )
}

function CommandLabel({ command }: { command: string }) {
  const tokens = useCodeTokens(command, { name: 'bash' })
  return <HighlightedText text={command} ranges={[]} tokens={tokens} />
}

function statusLine(call: ToolCall): string {
  const parts: string[] = []
  // These share the failed icon, so say which one it was.
  if (call.status === 'timeout') parts.push('timed out')
  if (call.status === 'killed') parts.push('killed')
  if (call.background) parts.push('background')
  if (call.exit) parts.push(`exit ${call.exit}`)
  if (call.completed) parts.push(formatDuration(call.started, call.completed))
  return parts.join(' · ')
}

function iconStatus(status: ToolCall['status']): ComponentProps<typeof ToolStatusIcon>['status'] {
  if (status === 'preparing') return 'streaming'
  if (status === 'timeout' || status === 'killed') return 'error'
  return status
}

function statusTone(status: ToolCall['status']): string {
  if (status === 'error' || status === 'timeout' || status === 'killed') return 'text-destructive'
  if (status === 'running' || status === 'preparing') return 'text-emerald-500'
  return 'text-muted-foreground'
}
