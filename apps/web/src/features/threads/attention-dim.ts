import type { ClaraThread } from '@clara/api-contract'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { notifySettingChanged } from '@/lib/setting-events'

const HOUR_MS = 60 * 60_000
const DAY_MS = 24 * HOUR_MS

/** How long an Attention thread stays at full strength before the sidebar dims it. */
export const ATTENTION_DIM_DURATIONS_MS = [
  DAY_MS,
  3 * DAY_MS,
  7 * DAY_MS,
  14 * DAY_MS,
  30 * DAY_MS,
] as const

export type AttentionDimDurationMs = 0 | (typeof ATTENTION_DIM_DURATIONS_MS)[number]

/** Keeps its original name so saved and synced settings carry over. */
export const ATTENTION_DIM_KEY = 'clara.inboxDimAfter'

let cached: AttentionDimDurationMs | null = null
const listeners = new Set<() => void>()

export function isAttentionDimDuration(value: unknown): value is AttentionDimDurationMs {
  return (
    value === 0 ||
    (typeof value === 'number' && (ATTENTION_DIM_DURATIONS_MS as readonly number[]).includes(value))
  )
}

export function parseAttentionDimDuration(raw: string | null): AttentionDimDurationMs | null {
  if (raw === null || raw.trim() === '') return null
  const value = Number(raw)
  return isAttentionDimDuration(value) ? value : null
}

export function attentionDimDurationLabel(durationMs: AttentionDimDurationMs): string {
  if (durationMs === 0) return 'Off'
  if (durationMs < HOUR_MS) return count(durationMs / 60_000, 'minute')
  if (durationMs < DAY_MS) return count(durationMs / HOUR_MS, 'hour')
  const days = durationMs / DAY_MS
  return days % 7 === 0 ? count(days / 7, 'week') : count(days, 'day')
}

function count(value: number, unit: string): string {
  return `${value} ${unit}${value === 1 ? '' : 's'}`
}

export function readAttentionDimDuration(): AttentionDimDurationMs {
  if (cached !== null) return cached

  try {
    cached = parseAttentionDimDuration(window.localStorage.getItem(ATTENTION_DIM_KEY)) ?? 0
  } catch {
    cached = 0
  }

  return cached
}

export function saveAttentionDimDuration(durationMs: AttentionDimDurationMs): void {
  cached = durationMs

  try {
    window.localStorage.setItem(ATTENTION_DIM_KEY, String(durationMs))
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }

  notifySettingChanged(ATTENTION_DIM_KEY)
  for (const listener of listeners) listener()
}

export function subscribeAttentionDimDuration(listener: () => void): () => void {
  listeners.add(listener)

  const onStorage = (event: StorageEvent) => {
    if (event.key !== ATTENTION_DIM_KEY) return
    cached = null
    listener()
  }
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** When this Attention thread reaches the dim threshold, or null when it is exempt. */
export function attentionDimAt(
  thread: ClaraThread,
  durationMs: AttentionDimDurationMs
): number | null {
  if (durationMs === 0 || isArchivedThread(thread) || isSnoozedThread(thread)) return null
  const inboxed = thread.time.inboxed ?? thread.time.updated
  return Number.isFinite(inboxed) ? inboxed + durationMs : null
}

export type AttentionDimSchedule = {
  dimmed: ReadonlySet<string>
  /** The nearest future threshold, or null when no row will change while open. */
  next: number | null
}

/** Resolve which rows are dim now and when the sidebar next needs to recompute. */
export function attentionDimSchedule(
  threads: readonly ClaraThread[],
  durationMs: AttentionDimDurationMs,
  now: number
): AttentionDimSchedule {
  const dimmed = new Set<string>()
  let next: number | null = null

  for (const thread of threads) {
    const at = attentionDimAt(thread, durationMs)
    if (at === null) continue
    if (at <= now) {
      dimmed.add(thread.id)
      continue
    }
    if (next === null || at < next) next = at
  }

  return { dimmed, next }
}
