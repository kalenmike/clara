import { useEffect, useState } from 'react'

import type { ClaraThreadMessageAssistantTool, ClaraToolContent } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { useFindHighlight, useFindReveal, useSegmentRanges } from '@/components/chat/find-highlight'
import { HighlightedText } from '@/components/chat/highlighted-text'
import { transcriptSegmentIDs } from '@/features/chat/transcript-search'
import { formatDuration } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import {
  CaretRightIcon,
  WarningCircleIcon,
  CheckCircleIcon,
  SpinnerIcon,
  FileTextIcon,
  GlobeIcon,
  MagnifyingGlassIcon,
  TerminalIcon,
  WrenchIcon,
} from '@phosphor-icons/react'

function toolIcon(name: string) {
  switch (name) {
    case 'shell':
    case 'bash':
      return TerminalIcon
    case 'read':
    case 'write':
    case 'edit':
    case 'patch':
      return FileTextIcon
    case 'grep':
    case 'glob':
      return MagnifyingGlassIcon
    case 'webfetch':
    case 'websearch':
      return GlobeIcon
    default:
      return WrenchIcon
  }
}

function ToolContentEntry({
  messageID,
  toolID,
  item,
  index,
}: {
  messageID: string
  toolID: string
  item: ClaraToolContent
  index: number
}) {
  const segmentID = transcriptSegmentIDs.toolContent(messageID, toolID, index)
  const ranges = useSegmentRanges(segmentID)

  if (item.type === 'text') {
    return (
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/50 p-2 font-mono text-[11px] leading-relaxed">
        <HighlightedText text={item.text} ranges={ranges} segmentID={segmentID} />
      </pre>
    )
  }

  return (
    <a
      href={item.uri}
      target="_blank"
      rel="noreferrer"
      className="block truncate rounded-md border px-2 py-1 text-[11px] underline"
    >
      <HighlightedText text={item.name ?? item.uri} ranges={ranges} segmentID={segmentID} />
    </a>
  )
}

function ToolContent({
  messageID,
  toolID,
  content,
}: {
  messageID: string
  toolID: string
  content: ClaraToolContent[] | undefined
}) {
  if (!content?.length) return null
  return (
    <div className="space-y-2">
      {content.map((item, index) => (
        <ToolContentEntry
          key={index}
          messageID={messageID}
          toolID={toolID}
          item={item}
          index={index}
        />
      ))}
    </div>
  )
}

export function ToolCard({
  tool,
  messageID,
  revealed = false,
}: {
  tool: ClaraThreadMessageAssistantTool
  messageID: string
  /** Selected in the Tool Calls list, so open the card. */
  revealed?: boolean
}) {
  const [open, setOpen] = useState(tool.state.status === 'error')
  const revealPrefix = `${messageID}:tool:${tool.id}:`
  const revealActive = useFindReveal(revealPrefix)
  const reveal = useFindHighlight()?.reveal ?? null
  const revealMatchID = reveal?.matchID ?? null
  const revealSegmentID = reveal?.segmentID ?? null
  const inputSegmentID = transcriptSegmentIDs.toolInput(messageID, tool.id)
  const inputRanges = useSegmentRanges(inputSegmentID)
  const errorSegmentID = transcriptSegmentIDs.toolError(messageID, tool.id)
  const errorRanges = useSegmentRanges(errorSegmentID)

  useEffect(() => {
    if (revealActive) setOpen(true)
  }, [revealActive, revealMatchID, revealPrefix, revealSegmentID])

  useEffect(() => {
    if (revealed) setOpen(true)
  }, [revealed])

  const Icon = toolIcon(tool.name)
  const status = tool.state.status
  const duration = tool.time.completed
    ? formatDuration(tool.time.created, tool.time.completed)
    : undefined

  const input =
    tool.state.status === 'streaming' ? tool.state.input : JSON.stringify(tool.state.input, null, 2)

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="my-2">
      <div className="overflow-hidden rounded-lg border bg-card">
        <CollapsibleTrigger asChild>
          <button
            type="button"
            data-tool-call={tool.id}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-accent/50"
          >
            <CaretRightIcon
              className={cn(
                'size-3.5 text-muted-foreground transition-transform',
                open && 'rotate-90'
              )}
            />
            <Icon className="size-3.5 text-muted-foreground" />
            <span className="font-mono font-medium">{tool.name}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {typeof tool.state.input === 'object' && tool.state.input !== null
                ? summarizeInput(tool.state.input as Record<string, unknown>)
                : ''}
            </span>
            {duration && <span className="text-[10px] text-muted-foreground">{duration}</span>}
            <StatusBadge status={status} />
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className="space-y-3 border-t px-3 py-2">
            {input && input !== '{}' && (
              <div>
                <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  Input
                </div>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/50 p-2 font-mono text-[11px]">
                  <HighlightedText text={input} ranges={inputRanges} segmentID={inputSegmentID} />
                </pre>
              </div>
            )}

            {tool.state.status === 'completed' && (
              <ToolContent messageID={messageID} toolID={tool.id} content={tool.state.content} />
            )}

            {tool.state.status === 'error' && (
              <div className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-[11px] text-destructive">
                <HighlightedText
                  text={tool.state.error.message}
                  ranges={errorRanges}
                  segmentID={errorSegmentID}
                />
              </div>
            )}

            {tool.state.status === 'running' && (
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <SpinnerIcon className="size-3 animate-spin" /> Running…
              </div>
            )}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}

function StatusBadge({ status }: { status: ClaraThreadMessageAssistantTool['state']['status'] }) {
  if (status === 'completed') {
    return (
      <Badge variant="secondary" className="gap-1 text-[10px] text-emerald-500">
        <CheckCircleIcon className="size-3" /> done
      </Badge>
    )
  }
  if (status === 'error') {
    return (
      <Badge variant="secondary" className="gap-1 text-[10px] text-destructive">
        <WarningCircleIcon className="size-3" /> failed
      </Badge>
    )
  }
  if (status === 'running') {
    return (
      <Badge variant="secondary" className="gap-1 text-[10px]">
        <SpinnerIcon className="size-3 animate-spin" /> running
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="text-[10px]">
      preparing
    </Badge>
  )
}

function summarizeInput(input: Record<string, unknown>): string {
  for (const key of ['command', 'path', 'pattern', 'query', 'url', 'description']) {
    const value = input[key]
    if (typeof value === 'string' && value.length > 0) return value
  }
  const first = Object.values(input)[0]
  return typeof first === 'string' ? first : ''
}
