import { useState } from 'react'
import {
  CircleHelp,
  CircleSlash,
  FolderSymlink,
  Hammer,
  Info,
  ListTodo,
  Play,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react'
import { Avatar, AvatarFallback } from '@clara/ui/components/avatar'
import { MessageRow } from '@/components/chat/message-row'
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
  icon: LucideIcon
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

function SystemAvatar({ icon: Icon, tone }: { icon: LucideIcon; tone: SystemTone }) {
  return (
    <Avatar aria-hidden="true" className="size-9">
      <AvatarFallback className={cn('font-medium', TONE_CLASSES[tone])}>
        <Icon className="size-4" aria-hidden="true" />
      </AvatarFallback>
    </Avatar>
  )
}

function iconFor(kind: SystemEventKind): LucideIcon {
  switch (kind) {
    case 'plan-request':
      return ListTodo
    case 'plan-update':
      return RefreshCw
    case 'build-start':
      return Hammer
    case 'draft-start':
      return Play
    case 'location-switched':
      return FolderSymlink
    case 'question-answer':
      return CircleHelp
    case 'question-dismissed':
      return CircleSlash
    case 'system-reminder':
      return Info
    default:
      return Info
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
