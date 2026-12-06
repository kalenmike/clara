import { useState } from 'react'
import {
  QuestionIcon,
  FolderSimpleIcon,
  HammerIcon,
  InfoIcon,
  ListChecksIcon,
  PlayIcon,
  ArrowsClockwiseIcon,
} from '@phosphor-icons/react'
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'
import { Avatar, AvatarFallback } from '@clara/ui/components/avatar'
import { Badge } from '@clara/ui/components/badge'
import { MessageAvatar, MessageRow } from '@/components/chat/message-row'
import { firstLine } from '@/features/chat/message-preview'
import type { SystemEvent, SystemEventKind } from '@/features/chat/system-events'
import { cn } from '@clara/ui/lib/utils'

/** The tinted avatar background used by a system row. */
export type SystemTone = 'info' | 'success' | 'warning' | 'accent' | 'muted'

const TONE_CLASSES: Record<SystemTone, string> = {
  info: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
  success: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  warning: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  accent: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  muted: 'bg-muted text-muted-foreground',
}

/**
 * A system row is a part of the transcript that did not come from a person
 * typing. It shares the message row's avatar, header, timestamp, preview, and
 * fold behavior, but shows a category instead of a sender.
 */
export function SystemRow({
  title,
  icon,
  tone,
  time,
  message,
  detail,
}: {
  title: string
  icon: PhosphorIcon
  tone: SystemTone
  time: number
  message: string
  detail?: string
}) {
  const [open, setOpen] = useState(false)
  const preview = firstLine(message)
  const lines = message.split('\n').filter((line) => line.trim().length > 0)
  const hasMore = Boolean(detail) || lines.length > 1 || message.length > 96

  return (
    <MessageRow
      avatar={<SystemAvatar icon={icon} tone={tone} />}
      sender={title}
      timestamp={time}
      collapsed={!hasMore || !open}
      preview={preview}
      collapsible={hasMore}
      onToggle={() => setOpen((value) => !value)}
    >
      <p className="break-words whitespace-pre-wrap">{message}</p>
      {detail ? (
        <p className="mt-2 break-words whitespace-pre-wrap text-muted-foreground">{detail}</p>
      ) : null}
    </MessageRow>
  )
}

export function SystemEventRow({ event }: { event: SystemEvent }) {
  if (event.actor === 'user') return <UserEventRow event={event} />

  return (
    <SystemRow
      title={event.title}
      icon={iconFor(event.kind)}
      tone={toneFor(event.kind)}
      time={event.time}
      message={event.message}
      detail={event.detail}
    />
  )
}

/**
 * A user-input event is something the person did, such as answering a question
 * or confirming a handoff. It keeps the user avatar and sender, with the event
 * category as a chip so it is not mistaken for a typed prompt.
 */
function UserEventRow({ event }: { event: SystemEvent }) {
  const [open, setOpen] = useState(false)
  const Icon = iconFor(event.kind)
  const preview = event.preview ?? firstLine(event.message)
  const hasMore = Boolean(event.detail)

  return (
    <MessageRow
      avatar={<MessageAvatar role="user" />}
      sender="You"
      senderSuffix={
        <Badge
          variant="secondary"
          className="h-4 shrink-0 gap-1 px-1.5 text-[10px] font-normal text-muted-foreground"
          title={event.title}
        >
          <Icon className="size-3" aria-hidden="true" />
          {event.title}
        </Badge>
      }
      timestamp={event.time}
      collapsed={!hasMore || !open}
      preview={preview}
      collapsible={hasMore}
      onToggle={() => setOpen((value) => !value)}
    >
      {event.detail ? <p className="break-words whitespace-pre-wrap">{event.detail}</p> : null}
    </MessageRow>
  )
}

function SystemAvatar({ icon: Icon, tone }: { icon: PhosphorIcon; tone: SystemTone }) {
  return (
    <Avatar aria-hidden="true" className="size-9">
      <AvatarFallback className={cn('font-medium', TONE_CLASSES[tone])}>
        <Icon className="size-4" aria-hidden="true" />
      </AvatarFallback>
    </Avatar>
  )
}

function iconFor(kind: SystemEventKind): PhosphorIcon {
  switch (kind) {
    case 'plan-request':
      return ListChecksIcon
    case 'plan-update':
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
    case 'question-answer':
      return 'info'
    case 'location-switched':
      return 'warning'
    case 'question-dismissed':
    case 'system-reminder':
      return 'muted'
    default:
      return 'muted'
  }
}
