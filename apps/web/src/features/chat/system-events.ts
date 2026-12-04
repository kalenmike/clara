import type {
  ClaraJsonValue,
  ClaraSessionMessageLocationSwitched,
  ClaraSessionMessageSynthetic,
} from '@clara/api-contract'

/** Synthetic inputs Clara writes for one-click actions. */
export type ClaraEventKind = 'plan-request' | 'plan-update' | 'build-start' | 'draft-start'

/** Every system event Clara can render in the transcript. */
export type SystemEventKind =
  | ClaraEventKind
  | 'location-switched'
  | 'question-answer'
  | 'question-dismissed'
  | 'system-reminder'

const SYSTEM_REMINDER_TAG = /<system-reminder>([\s\S]*?)<\/system-reminder>/gi

export type SystemEvent = {
  id: string
  kind: SystemEventKind
  /** Short category shown where a message row shows its sender. */
  title: string
  /** Full message; the row previews its first line. */
  message: string
  /** Extra content revealed when the row expands. */
  detail?: string
  /** Events the person caused read as their own input instead of a notice. */
  actor?: 'user'
  /** One-line collapsed preview; defaults to the first line of the message. */
  preview?: string
  time: number
}

const CLARA_TITLES: Record<ClaraEventKind, string> = {
  'plan-request': 'Plan',
  'plan-update': 'Plan',
  'build-start': 'Confirmation',
  'draft-start': 'Confirmation',
}

const CLARA_LABELS: Record<ClaraEventKind, string> = {
  'plan-request': 'Requested a plan',
  'plan-update': 'Requested a plan update',
  'build-start': 'Started work',
  'draft-start': 'Started saved draft',
}

const CLARA_PREVIEWS: Partial<Record<ClaraEventKind, string>> = {
  'build-start': 'Confirmed. Start Work',
  'draft-start': 'Confirmed. Start saved draft.',
}

/**
 * Metadata written on Clara's synthetic inputs. The server persists this with
 * the message but never sends it to the model.
 */
export function claraEventMetadata(
  kind: ClaraEventKind,
  preview?: string
): Record<string, ClaraJsonValue> {
  return preview ? { clara: { kind, preview } } : { clara: { kind } }
}

/** Whether a synthetic message was written by one of Clara's own actions. */
export function isClaraSynthetic(message: ClaraSessionMessageSynthetic): boolean {
  return readClaraEvent(message) !== null
}

export function readClaraEvent(message: ClaraSessionMessageSynthetic): SystemEvent | null {
  const clara = readRecord(message.metadata?.clara)
  const kind = clara?.kind
  if (!isClaraKind(kind)) return null

  const detail = typeof clara?.detail === 'string' ? clara.detail : undefined
  const preview = typeof clara?.preview === 'string' ? clara.preview.trim() : ''
  return {
    id: message.id,
    kind,
    title: CLARA_TITLES[kind],
    message: message.description?.trim() || CLARA_LABELS[kind],
    detail,
    ...(kind === 'build-start' || kind === 'draft-start'
      ? { actor: 'user' as const, preview: preview || CLARA_PREVIEWS[kind] }
      : {}),
    time: message.time.created,
  }
}

/**
 * The harness records a session moving to another directory as a message. Show
 * it as a system row so the switch reads as a transcript event, not a prompt.
 */
export function locationEvent(message: ClaraSessionMessageLocationSwitched): SystemEvent {
  const path = message.subpath?.trim() || message.location.directory
  return {
    id: message.id,
    kind: 'location-switched',
    title: 'Navigation',
    message: `Location changed to ${path}`,
    time: message.time.created,
  }
}

/**
 * The harness injects model-facing mode reminders as untagged synthetic messages.
 * They are not part of the conversation, but the reader can still inspect them
 * through a collapsed system row instead of the raw tagged text.
 */
export function readSystemReminder(message: ClaraSessionMessageSynthetic): SystemEvent | null {
  const detail = systemReminderDetail(message.text)
  if (!detail) return null

  return {
    id: message.id,
    kind: 'system-reminder',
    title: 'Announcement',
    message: detail,
    time: message.time.created,
  }
}

export function isSystemReminder(message: ClaraSessionMessageSynthetic): boolean {
  return systemReminderDetail(message.text) !== null
}

function systemReminderDetail(text: string): string | null {
  const parts = [...text.matchAll(SYSTEM_REMINDER_TAG)]
    .map((match) => match[1]?.trim() ?? '')
    .filter((part) => part.length > 0)

  return parts.length > 0 ? parts.join('\n\n') : null
}

function isClaraKind(kind: ClaraJsonValue | undefined): kind is ClaraEventKind {
  return (
    kind === 'plan-request' ||
    kind === 'plan-update' ||
    kind === 'build-start' ||
    kind === 'draft-start'
  )
}

export function readRecord(
  value: ClaraJsonValue | undefined
): Record<string, ClaraJsonValue> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value
}
