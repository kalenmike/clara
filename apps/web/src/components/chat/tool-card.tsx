import { useEffect, useState } from 'react'

import type { ClaraThreadMessageAssistantTool } from '@clara/api-contract'
import { ActivityDisclosure } from '@/components/chat/activity-disclosure'
import { useFindHighlight, useFindReveal } from '@/components/chat/find-highlight'
import { ToolCallBody } from '@/components/chat/tool-views/tool-call-body'
import { toolArgumentText } from '@/features/chat/message-preview'
import { TOOL_TONE_CLASSES, toolTone } from '@/features/chat/tool-tone'
import { formatDuration } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import { WarningCircleIcon, CheckIcon, SpinnerIcon } from '@phosphor-icons/react'

export function ToolCard({
  tool,
  messageID,
  directory,
  revealed = false,
}: {
  tool: ClaraThreadMessageAssistantTool
  messageID: string
  /** The thread directory used to shorten the path in the header. */
  directory?: string
  /** Selected in the Tool Calls list, so open it. */
  revealed?: boolean
}) {
  const [open, setOpen] = useState(tool.state.status === 'error')
  const revealPrefix = `${messageID}:tool:${tool.id}:`
  const revealActive = useFindReveal(revealPrefix)
  const reveal = useFindHighlight()?.reveal ?? null
  const revealMatchID = reveal?.matchID ?? null
  const revealSegmentID = reveal?.segmentID ?? null

  useEffect(() => {
    if (revealActive) setOpen(true)
  }, [revealActive, revealMatchID, revealPrefix, revealSegmentID])

  useEffect(() => {
    if (revealed) setOpen(true)
  }, [revealed])

  const status = tool.state.status
  const duration = tool.time.completed
    ? formatDuration(tool.time.created, tool.time.completed)
    : undefined

  return (
    <ActivityDisclosure
      open={open}
      onOpenChange={setOpen}
      data-tool-call={tool.id}
      className="w-full"
      label={
        <>
          <span className={cn('shrink-0', TOOL_TONE_CLASSES[toolTone(tool.name)])}>
            {tool.name}
          </span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground/60">
            {toolArgumentText(tool, directory)}
          </span>
          <StatusIcon status={status} />
          {/* A steady width keeps the status icons in one column. */}
          <span className="min-w-10 shrink-0 text-right text-muted-foreground/60 tabular-nums">
            {duration}
          </span>
        </>
      }
    >
      <ToolCallBody tool={tool} messageID={messageID} />
    </ActivityDisclosure>
  )
}

/** Running, done, or failed. A call still streaming its input counts as running. */
function StatusIcon({ status }: { status: ClaraThreadMessageAssistantTool['state']['status'] }) {
  if (status === 'completed') {
    return (
      <CheckIcon
        role="img"
        aria-label="Done"
        className="size-3 shrink-0 text-muted-foreground/60"
      />
    )
  }
  if (status === 'error') {
    return (
      <WarningCircleIcon
        role="img"
        aria-label="Failed"
        className="size-3 shrink-0 text-destructive"
      />
    )
  }
  return (
    <SpinnerIcon
      role="img"
      aria-label="Running"
      className="size-3 shrink-0 animate-spin [animation-duration:2s] motion-reduce:animate-none"
    />
  )
}
