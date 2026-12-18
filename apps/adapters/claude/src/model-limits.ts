import type { ClaraModel } from '@clara/api-contract'

export type ClaudeModelLimit = {
  context: number
  output: number
}

export type ClaudeObservedModelLimit = {
  context?: number
  output?: number
}

export type ClaudeModelUsageLimitFields = {
  contextWindow?: number
  maxOutputTokens?: number
  canonicalModel?: string
}

export type ClaudeModelLimitRow = {
  value: string
  resolvedModel?: string
  limit?: ClaraModel['limit']
}

export const DEFAULT_CLAUDE_MODEL_LIMIT: ClaudeModelLimit = {
  context: 200_000,
  output: 64_000,
}

/**
 * Read the context and output limits Claude reported for a turn's models,
 * keyed by both the raw model id and its canonical id. Invalid values are
 * dropped so zeroed crash results never poison the catalog.
 */
export function extractObservedModelLimits(
  modelUsage: Record<string, ClaudeModelUsageLimitFields | undefined>
): Record<string, ClaudeObservedModelLimit> {
  const result: Record<string, ClaudeObservedModelLimit> = {}
  for (const [model, usage] of Object.entries(modelUsage)) {
    if (!usage) continue
    const limit = validatedObserved({
      context: usage.contextWindow,
      output: usage.maxOutputTokens,
    })
    if (!hasLimitFields(limit)) continue
    addObserved(result, model, limit)
    const canonical = usage.canonicalModel?.trim()
    if (canonical) addObserved(result, canonical, limit)
  }
  return result
}

/** Merge new observations into the gateway's store, reporting real changes. */
export function mergeObservedModelLimits(
  current: Record<string, ClaudeObservedModelLimit>,
  observed: Record<string, ClaudeObservedModelLimit>
): { limits: Record<string, ClaudeObservedModelLimit>; changed: boolean } {
  const limits: Record<string, ClaudeObservedModelLimit> = { ...current }
  let changed = false
  for (const [model, value] of Object.entries(observed)) {
    const next = validatedObserved(value)
    if (!hasLimitFields(next)) continue
    const previous = limits[model] ?? {}
    const merged: ClaudeObservedModelLimit = {
      ...(previous.context !== undefined ? { context: previous.context } : {}),
      ...(previous.output !== undefined ? { output: previous.output } : {}),
      ...(next.context !== undefined ? { context: next.context } : {}),
      ...(next.output !== undefined ? { output: next.output } : {}),
    }
    if (
      merged.context !== previous.context ||
      merged.output !== previous.output ||
      !(model in limits)
    ) {
      limits[model] = merged
      changed = true
    }
  }
  return { limits, changed }
}

/** Match a catalog row by raw id, resolved/canonical id, or `[1m]` alias. */
export function normalizeClaudeModelID(id: string): string {
  return id
    .trim()
    .replace(/(?:\[1m\])+$/i, '')
    .trim()
}

/**
 * Apply observed limits to catalog rows. Observed values win over existing row
 * limits and defaults; unobserved rows keep their existing limits or fall back
 * only in modelList.
 */
export function applyObservedModelLimits<T extends ClaudeModelLimitRow>(
  models: readonly T[],
  observed: Record<string, ClaudeObservedModelLimit>,
  fallback: ClaudeModelLimit = DEFAULT_CLAUDE_MODEL_LIMIT
): Array<T & ClaudeModelLimitRow> {
  const lookup = buildObservedLookup(observed)
  return models.map((model): T & ClaudeModelLimitRow => {
    const match = lookup(model)
    if (!match) {
      if (!model.limit) return model
      const base = resolveModelLimit(model.limit, fallback)
      return base === model.limit ? model : { ...model, limit: base }
    }
    const base = resolveModelLimit(model.limit, fallback)
    const context = match.context ?? base.context
    const output = match.output ?? base.output
    return { ...model, limit: { ...base, context, output } }
  })
}

/** Replace missing, non-finite, or non-positive limit fields with fallbacks. */
export function resolveModelLimit(
  limit: ClaraModel['limit'] | undefined,
  fallback: ClaudeModelLimit = DEFAULT_CLAUDE_MODEL_LIMIT
): ClaraModel['limit'] {
  const context = positive(limit?.context) ?? fallback.context
  const output = positive(limit?.output) ?? fallback.output
  if (limit && limit.context === context && limit.output === output) return limit
  return { ...(limit ?? {}), context, output }
}

function buildObservedLookup(
  observed: Record<string, ClaudeObservedModelLimit>
): (row: ClaudeModelLimitRow) => ClaudeObservedModelLimit | undefined {
  const entries = Object.entries(observed)
  const normalized = new Map<string, ClaudeObservedModelLimit>()
  for (const [model, value] of entries) {
    const key = model.trim()
    const limit = validatedObserved(value)
    if (!key || !hasLimitFields(limit)) continue
    const normalizedKey = normalizeClaudeModelID(key)
    const existing = normalized.get(normalizedKey)
    if (existing) fillMissing(existing, limit)
    else normalized.set(normalizedKey, limit)
  }

  return (row) => {
    const aliases = [row.value, row.resolvedModel]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim())
    const found: ClaudeObservedModelLimit = {}
    let matched = false

    for (const alias of aliases) {
      if (!Object.hasOwn(observed, alias)) continue
      fillMissing(found, validatedObserved(observed[alias]))
      matched = true
    }
    for (const alias of aliases) {
      const hit = normalized.get(normalizeClaudeModelID(alias))
      if (!hit) continue
      fillMissing(found, hit)
      matched = true
    }
    return matched && hasLimitFields(found) ? found : undefined
  }
}

function addObserved(
  target: Record<string, ClaudeObservedModelLimit>,
  model: string,
  limit: ClaudeObservedModelLimit
): void {
  const key = model.trim()
  if (!key) return
  const existing = target[key]
  if (!existing) {
    target[key] = { ...limit }
    return
  }
  fillMissing(existing, limit)
}

function validatedObserved(value: ClaudeObservedModelLimit | undefined): ClaudeObservedModelLimit {
  const context = positive(value?.context)
  const output = positive(value?.output)
  return {
    ...(context !== undefined ? { context } : {}),
    ...(output !== undefined ? { output } : {}),
  }
}

function fillMissing(target: ClaudeObservedModelLimit, source: ClaudeObservedModelLimit): void {
  if (target.context === undefined && source.context !== undefined) target.context = source.context
  if (target.output === undefined && source.output !== undefined) target.output = source.output
}

function hasLimitFields(limit: ClaudeObservedModelLimit): boolean {
  return limit.context !== undefined || limit.output !== undefined
}

function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}
