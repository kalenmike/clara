import { useState } from 'react'

import type { BackgroundTask } from '@clara/shared-types'
import { ActivityDisclosure } from '@/components/chat/activity-disclosure'
import {
  MessageActionLayer,
  MessageActionMenu,
  MessageRail,
  type MessageStar,
} from '@/components/chat/message-actions'
import { canOpenMessageActions } from '@/components/chat/message-tap'
import { StarredMark } from '@/components/chat/message-row'
import { Markdown } from '@/components/chat/markdown'
import { CodeBlock } from '@/components/chat/tool-views/tool-call-body'
import type { SystemEvent } from '@/features/chat/system-events'
import { useIsTouchDevice } from '@/hooks/use-is-touch-device'
import { formatCompactAge, formatFullDateTime } from '@/lib/format'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { CheckCircleIcon, InfoIcon, StopCircleIcon, XCircleIcon } from '@phosphor-icons/react'

/**
 * A finished background task. It reads like a tool call but stands on its own
 * row, because it arrives after the reply that started it and usually prompts
 * the next one.
 */
export function BackgroundTaskRow({
  event,
  task,
  star,
}: {
  event: SystemEvent
  task: BackgroundTask
  star?: MessageStar
}) {
  const [open, setOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const touch = useIsTouchDevice()
  const tapOpensMenu = touch && Boolean(star)
  const openMenuFromTap = (event: React.MouseEvent<HTMLElement>) => {
    if (!tapOpensMenu || event.defaultPrevented) return
    if (!(event.target instanceof Element)) return
    if (!canOpenMessageActions(event.target, window.getSelection())) return
    setMenuOpen(true)
  }
  const facts = [
    { label: 'status', value: task.status },
    { label: 'output', value: task.outputFile },
  ].filter((fact) => fact.value)

  return (
    <article
      className="group/row relative px-2 py-2 sm:px-4"
      onClick={tapOpensMenu ? openMenuFromTap : undefined}
    >
      {/* The transparent border keeps the text on the message rows' left edge. */}
      <div className={cn('min-w-0 border-l-[3px] border-transparent pl-1.5', star && 'pr-12')}>
        <ActivityDisclosure
          open={open}
          onOpenChange={setOpen}
          className="w-full"
          label={
            <>
              <TaskStatusIcon status={task.status} />
              <Text
                as="span"
                variant="caption"
                className="min-w-0 flex-1 truncate text-foreground/80"
              >
                {event.message}
              </Text>
              {star?.starred ? <StarredMark /> : null}
              <time
                className="shrink-0 text-muted-foreground/60 tabular-nums"
                dateTime={new Date(event.time).toISOString()}
                title={formatFullDateTime(event.time)}
              >
                {formatCompactAge(event.time)}
              </time>
            </>
          }
        >
          <div className="space-y-2 py-1">
            {/* The line above truncates, so the open row repeats it in full. */}
            <Text as="p" className="break-words whitespace-pre-wrap text-foreground/80">
              {event.message}
            </Text>
            {task.command ? (
              <CodeBlock
                text={task.command}
                language="bash"
                segmentID={`${event.id}:background-command`}
              />
            ) : null}
            {facts.length > 0 ? (
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                {facts.map((fact) => (
                  <span key={fact.label} className="min-w-0 break-all">
                    <span className="text-muted-foreground/60">{fact.label}: </span>
                    {fact.value}
                  </span>
                ))}
              </div>
            ) : null}
            {task.note ? (
              <Text as="p" className="break-words whitespace-pre-wrap">
                {task.note}
              </Text>
            ) : null}
            {task.result ? (
              <Text as="div" variant="body" className="text-foreground">
                <Markdown>{task.result}</Markdown>
              </Text>
            ) : null}
          </div>
        </ActivityDisclosure>
      </div>
      <MessageActionLayer>
        <MessageRail star={star} collapsed={!open} />
        <MessageActionMenu star={star} open={menuOpen} onOpenChange={setMenuOpen} />
      </MessageActionLayer>
    </article>
  )
}

function TaskStatusIcon({ status }: { status: BackgroundTask['status'] }) {
  switch (status) {
    case 'completed':
      return (
        <CheckCircleIcon
          role="img"
          aria-label="Completed"
          className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
        />
      )
    case 'failed':
      return (
        <XCircleIcon
          role="img"
          aria-label="Failed"
          className="size-3.5 shrink-0 text-destructive"
        />
      )
    case 'stopped':
      return (
        <StopCircleIcon
          role="img"
          aria-label="Stopped"
          className="size-3.5 shrink-0 text-muted-foreground"
        />
      )
    default:
      return (
        <InfoIcon
          role="img"
          aria-label="Background task"
          className="size-3.5 shrink-0 text-muted-foreground"
        />
      )
  }
}
