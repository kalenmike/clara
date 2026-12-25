import type { ClaraPlanUsage, ClaraPlanUsageWindow, ClaraTokenUsage } from '@clara/api-contract'
import { isRecord, type AcpTurnUsage } from './acp/types.ts'
import { PROVIDER_ID } from './models.ts'

const WINDOW_LABELS: Record<string, string> = { weekly: 'Weekly limit', '5h': '5-hour limit' }

export function emptyTokens(): ClaraTokenUsage {
  return { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }
}

/** Antigravity counts thinking inside output; Clara keeps the two apart. */
export function toTokens(usage: AcpTurnUsage | undefined): ClaraTokenUsage {
  const reasoning = usage?.thoughtTokens ?? 0
  return {
    input: usage?.inputTokens ?? 0,
    output: Math.max(0, (usage?.outputTokens ?? 0) - reasoning),
    reasoning,
    cache: { read: usage?.cachedReadTokens ?? 0, write: usage?.cachedWriteTokens ?? 0 },
  }
}

export function addTokens(left: ClaraTokenUsage, right: ClaraTokenUsage): ClaraTokenUsage {
  return combine(left, right, 1)
}

/**
 * The newest model call in a turn. Antigravity reports running totals, but a
 * message's tokens must describe one call for the context meter to be right.
 */
export function lastCall(total: ClaraTokenUsage, before: ClaraTokenUsage): ClaraTokenUsage {
  return combine(total, before, -1)
}

function combine(left: ClaraTokenUsage, right: ClaraTokenUsage, sign: 1 | -1): ClaraTokenUsage {
  const of = (a: number, b: number) => Math.max(0, a + sign * b)
  return {
    input: of(left.input, right.input),
    output: of(left.output, right.output),
    reasoning: of(left.reasoning, right.reasoning),
    cache: {
      read: of(left.cache.read, right.cache.read),
      write: of(left.cache.write, right.cache.write),
    },
  }
}

/** Map `agy usage --json` to Clara's plan usage, or null when it has no limits. */
export function toPlanUsage(response: unknown): ClaraPlanUsage | null {
  const command = isRecord(response) ? response.command : undefined
  const data = isRecord(command) ? command.data : undefined
  const groups = isRecord(data) && Array.isArray(data.groups) ? data.groups : []
  const windows = groups.flatMap((group: unknown) => {
    if (!isRecord(group) || !Array.isArray(group.buckets)) return []
    const name = groups.length > 1 && typeof group.name === 'string' ? group.name : undefined
    return group.buckets.flatMap((bucket: unknown) => toWindow(bucket, name))
  })
  return windows.length > 0 ? { providerID: PROVIDER_ID, plan: 'Antigravity', windows } : null
}

function toWindow(bucket: unknown, group: string | undefined): ClaraPlanUsageWindow[] {
  if (!isRecord(bucket)) return []
  const { id, window, name, remaining_fraction: remaining, reset_time: reset } = bucket
  if (typeof id !== 'string' || typeof remaining !== 'number' || !Number.isFinite(remaining)) {
    return []
  }
  const known = typeof window === 'string' ? WINDOW_LABELS[window] : undefined
  const label = known ?? (typeof name === 'string' ? name : id)
  const resetsAt = typeof reset === 'string' ? Date.parse(reset) : NaN
  return [
    {
      id,
      label: group ? `${label} · ${group}` : label,
      usedPercent: Math.min(100, Math.max(0, (1 - remaining) * 100)),
      ...(Number.isFinite(resetsAt) ? { resetsAt } : {}),
      ...(remaining <= 0 ? { limited: true } : {}),
    },
  ]
}
