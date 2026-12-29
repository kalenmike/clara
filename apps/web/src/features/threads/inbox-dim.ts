import type { ClaraThread } from '@clara/api-contract'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { notifySettingChanged } from '@/lib/setting-events'

const HOUR_MS = 60 * 60_000
const DAY_MS = 24 * HOUR_MS

/** How long an Inbox thread stays at full strength before the sidebar dims it. */
export const INBOX_DIM_DURATIONS_MS = [
  DAY_MS,
  3 * DAY_MS,
  7 * DAY_MS,
  14 * DAY_MS,
  30 * DAY_MS,
] as const

export type InboxDimDurationMs = 0 | (typeof INBOX_DIM_DURATIONS_MS)[number]

export const INBOX_DIM_KEY = 'clara.inboxDimAfter'

let cached: InboxDimDurationMs | null = null
const listeners = new Set<() => void>()

export function isInboxDimDuration(value: unknown): value is InboxDimDurationMs {
  return (
    value === 0 ||
    (typeof value === 'number' && (INBOX_DIM_DURATIONS_MS as readonly number[]).includes(value))
  )
}

export function parseInboxDimDuration(raw: string | null): InboxDimDurationMs | null {
  if (raw === null || raw.trim() === '') return null
  const value = Number(raw)
  return isInboxDimDuration(value) ? value : null
}

export function inboxDimDurationLabel(durationMs: InboxDimDurationMs): string {
  if (durationMs === 0) return 'Off'
  if (durationMs < HOUR_MS) return count(durationMs / 60_000, 'minute')
  if (durationMs < DAY_MS) return count(durationMs / HOUR_MS, 'hour')
  const days = durationMs / DAY_MS
  return days % 7 === 0 ? count(days / 7, 'week') : count(days, 'day')
}

function count(value: number, unit: string): string {
  return `${value} ${unit}${value === 1 ? '' : 's'}`
}

export function readInboxDimDuration(): InboxDimDurationMs {
  if (cached !== null) return cached

  try {
    cached = parseInboxDimDuration(window.localStorage.getItem(INBOX_DIM_KEY)) ?? 0
  } catch {
    cached = 0
  }

  return cached
}

export function saveInboxDimDuration(durationMs: InboxDimDurationMs): void {
  cached = durationMs

  try {
    window.localStorage.setItem(INBOX_DIM_KEY, String(durationMs))
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }

  notifySettingChanged(INBOX_DIM_KEY)
  for (const listener of listeners) listener()
}

export function subscribeInboxDimDuration(listener: () => void): () => void {
  listeners.add(listener)

  const onStorage = (event: StorageEvent) => {
    if (event.key !== INBOX_DIM_KEY) return
    cached = null
    listener()
  }
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** When this Inbox thread reaches the dim threshold, or null when it is exempt. */
export function inboxDimAt(thread: ClaraThread, durationMs: InboxDimDurationMs): number | null {
  if (durationMs === 0 || isArchivedThread(thread) || isSnoozedThread(thread)) return null
  const inboxed = thread.time.inboxed ?? thread.time.updated
  return Number.isFinite(inboxed) ? inboxed + durationMs : null
}

export type InboxDimSchedule = {
  dimmed: ReadonlySet<string>
  /** The nearest future threshold, or null when no row will change while open. */
  next: number | null
}

/** Resolve which rows are dim now and when the sidebar next needs to recompute. */
export function inboxDimSchedule(
  threads: readonly ClaraThread[],
  durationMs: InboxDimDurationMs,
  now: number
): InboxDimSchedule {
  const dimmed = new Set<string>()
  let next: number | null = null

  for (const thread of threads) {
    const at = inboxDimAt(thread, durationMs)
    if (at === null) continue
    if (at <= now) {
      dimmed.add(thread.id)
      continue
    }
    if (next === null || at < next) next = at
  }

  return { dimmed, next }
}
