import { useState } from 'react'
import {
  QuestionIcon,
  FolderSimpleIcon,
  HammerIcon,
  InfoIcon,
  ListChecksIcon,
  PlayIcon,
  TerminalWindowIcon,
  ArrowsClockwiseIcon,
} from '@phosphor-icons/react'
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'
import { BackgroundTaskRow } from '@/components/chat/background-task-row'
import type { MessageStar } from '@/components/chat/message-actions'
import { MessageRow } from '@/components/chat/message-row'
import { endsWithEllipsis, firstLinePreview } from '@/features/chat/message-preview'
import type { SystemEvent, SystemEventKind } from '@/features/chat/system-events'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'

/** The tint of a system row's category icon. */
export type SystemTone = 'info' | 'success' | 'warning' | 'accent' | 'muted'

const TONE_CLASSES: Record<SystemTone, string> = {
  info: 'text-sky-600 dark:text-sky-400',
  success: 'text-emerald-600 dark:text-emerald-400',
  warning: 'text-amber-600 dark:text-amber-400',
  accent: 'text-violet-600 dark:text-violet-400',
  muted: 'text-muted-foreground',
}

/**
 * A system row is a part of the transcript that did not come from a person
 * typing. It shares the message row's footer line, preview, and fold behavior,
 * but shows a category instead of a sender.
 */
export function SystemRow({
  title,
  icon: Icon,
  tone,
  time,
  message,
  detail,
  star,
}: {
  title: string
  icon: PhosphorIcon
  tone: SystemTone
  time: number
  message: string
  /** Shown under the message once the row opens. Text keeps its line breaks. */
  detail?: React.ReactNode
  star?: MessageStar
}) {
  const [open, setOpen] = useState(false)
  const preview = firstLinePreview(message)
  const lines = message.split('\n').filter((line) => line.trim().length > 0)
  const hasMore = Boolean(detail) || lines.length > 1 || message.length > 96

  return (
    <MessageRow
      sender={title}
      senderIcon={
        <Icon
          aria-hidden="true"
          className={cn('mr-1 inline size-3 align-[-0.125rem]', TONE_CLASSES[tone])}
        />
      }
      timestamp={time}
      collapsed={!hasMore || !open}
      preview={preview.text}
      previewMore={preview.omitted && !endsWithEllipsis(preview.text)}
      collapsible={hasMore}
      star={star}
      onToggle={() => setOpen((value) => !value)}
    >
      <Text as="p" className="break-words whitespace-pre-wrap">
        {message}
      </Text>
      {typeof detail === 'string' ? (
        <Text as="p" tone="muted" className="mt-2 break-words whitespace-pre-wrap">
          {detail}
        </Text>
      ) : detail ? (
        <div className="mt-2">{detail}</div>
      ) : null}
    </MessageRow>
  )
}

export function SystemEventRow({ event, star }: { event: SystemEvent; star?: MessageStar }) {
  if (event.actor === 'user') return <UserEventRow event={event} star={star} />
  if (event.task) return <BackgroundTaskRow event={event} task={event.task} star={star} />

  return (
    <SystemRow
      title={event.title}
      icon={iconFor(event.kind)}
      tone={toneFor(event.kind)}
      time={event.time}
      message={event.message}
      detail={event.detail}
      star={star}
    />
  )
}

/**
 * A user-input event is something the person did, such as answering a question
 * or confirming a handoff. It keeps the user's color and sender, and names the
 * event category so it is not mistaken for a typed prompt.
 */
function UserEventRow({ event, star }: { event: SystemEvent; star?: MessageStar }) {
  const [open, setOpen] = useState(false)
  const preview = event.preview ?? firstLinePreview(event.message).text
  const hasMore = Boolean(event.detail)

  return (
    <MessageRow
      sender="You"
      details={[event.title]}
      fromUser
      timestamp={event.time}
      collapsed={!hasMore || !open}
      preview={preview}
      collapsible={hasMore}
      star={star}
      onToggle={() => setOpen((value) => !value)}
    >
      {event.detail ? (
        <Text as="p" className="break-words whitespace-pre-wrap">
          {event.detail}
        </Text>
      ) : null}
    </MessageRow>
  )
}

function iconFor(kind: SystemEventKind): PhosphorIcon {
  switch (kind) {
    case 'plan-request':
      return ListChecksIcon
    case 'plan-update':
    case 'run-resume':
      return ArrowsClockwiseIcon
    case 'build-start':
      return HammerIcon
    case 'draft-start':
      return PlayIcon
    case 'location-switched':
      return FolderSimpleIcon
    case 'question-answer':
    case 'question-dismissed':
      return QuestionIcon
    case 'harness-notice':
      return TerminalWindowIcon
    case 'system-reminder':
      return InfoIcon
    default:
      return InfoIcon
  }
}

function toneFor(kind: SystemEventKind): SystemTone {
  switch (kind) {
    case 'build-start':
    case 'draft-start':
      return 'success'
    case 'plan-request':
    case 'plan-update':
    case 'run-resume':
    case 'question-answer':
      return 'info'
    case 'location-switched':
      return 'warning'
    case 'question-dismissed':
    case 'system-reminder':
    case 'harness-notice':
      return 'muted'
    default:
      return 'muted'
  }
}
