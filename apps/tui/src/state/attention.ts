import type { ClaraThread, ClaraSpace, ThreadMailboxSignals } from '@clara/sdk'
import { isSubagentThread, resolveAttentionKind } from '@clara/sdk'
import type { AttentionKind, SpaceSlot } from '../types.ts'
import { isThreadUnread } from './threads.ts'

/** Rows read so delegated runs cannot crowd primary threads out of a badge. */
export const SPACE_ATTENTION_FETCH_LIMIT = 50

/**
 * Primary threads folded into one inactive space's attention badge. Running
 * delegated children are counted across the whole fetched window instead.
 */
export const SPACE_ATTENTION_PROBE_LIMIT = 12

/** The order a space's badge picks when several threads need something. */
export const ATTENTION_PRIORITY: readonly AttentionKind[] = ['question', 'error', 'plan', 'review']

export type SpaceAttentionSummary = {
  kind: AttentionKind | null
  counts: Record<AttentionKind, number>
  running: number
}

/** The compact summary the header needs for one Space slot. */
export type SpaceSlotSummary = {
  kind: AttentionKind | null
  running: number
}

/**
 * A space badge summarizes primary threads. Delegated sub-agent runs stay in
 * their thread's Sub-agents dock, where the orchestrating agent owns the result,
 * but a running child still lights the space's running mark.
 */
export function filterSpaceAttentionThreads(threads: readonly ClaraThread[]): ClaraThread[] {
  return threads.filter((thread) => !isSubagentThread(thread))
}

/**
 * Count running delegated children across the fetched window. The parent turn
 * can settle while a child still works, so a space with no primary activity
 * would otherwise look quiet even though work is happening in it.
 */
export function countRunningSubagentThreads(
  threads: readonly ClaraThread[],
  running: Readonly<Record<string, unknown>> | undefined
): number {
  if (!running) return 0
  let count = 0
  for (const thread of threads) {
    if (!isSubagentThread(thread) || !running[thread.id]) continue
    count += 1
  }
  return count
}

/**
 * Fold one space's recent threads into a single badge. A running thread
 * stays in Outbox unless it is waiting for an answer, and a finished reply only
 * counts while it is still unread, so an already reviewed Inbox does not keep a
 * space lit up. Running children arrive pre-counted from outside the primary
 * attention window.
 */
export function summarizeSpaceAttention(input: {
  threads: readonly ClaraThread[]
  signals: ReadonlyMap<string, ThreadMailboxSignals>
  running: Readonly<Record<string, unknown>> | undefined
  awaitingInput: ReadonlySet<string>
  runningSubagents: number
}): SpaceAttentionSummary {
  const counts: Record<AttentionKind, number> = {
    error: 0,
    question: 0,
    plan: 0,
    review: 0,
  }
  let running = 0

  for (const thread of input.threads) {
    const isRunning = Boolean(input.running?.[thread.id])
    if (isRunning) running += 1

    const kind = resolveAttentionKind(
      input.signals.get(thread.id),
      thread.mode?.kind ?? (thread.agent === 'plan' ? 'plan' : 'act'),
      input.awaitingInput.has(thread.id)
    )
    if (!kind) continue
    if (isRunning && kind !== 'question') continue
    if (kind === 'review' && !isThreadUnread(thread)) continue
    counts[kind] += 1
  }

  return {
    kind: ATTENTION_PRIORITY.find((kind) => counts[kind] > 0) ?? null,
    counts,
    running: running + input.runningSubagents,
  }
}

/**
 * Build the fixed five slot header. Slots fill in configured order; a slot whose
 * Space is unavailable or missing stays empty so the header never reflows when
 * a choice is dropped.
 */
export function slotViews(
  spaces: readonly ClaraSpace[],
  spaceIDs: readonly string[],
  summaries: ReadonlyMap<string, SpaceSlotSummary>,
  activeSpaceID: string | undefined
): SpaceSlot[] {
  const byID = new Map(spaces.map((space) => [space.id, space] as const))
  const slots: SpaceSlot[] = []

  for (let index = 0; index < 5; index += 1) {
    const id = spaceIDs[index]
    const space = id ? byID.get(id) : undefined
    const summary = space ? summaries.get(space.id) : undefined
    slots.push({
      index,
      space,
      kind: summary?.kind ?? null,
      running: summary?.running ?? 0,
      active: Boolean(space && space.id === activeSpaceID),
    })
  }

  return slots
}
