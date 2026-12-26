import type { ClaraThreadMessageAssistant } from '@clara/api-contract'
import { hasTokenUsage, resolveDisplayCost, tokensContextTokens } from '@/features/cost/estimate'
import { formatCost, formatCount, formatTokens } from '@/lib/format'

/**
 * Usage for one stretch of agent work. Clara hides tool and reasoning steps
 * when Activity is off, so their token and cost totals are rolled into the next
 * visible reply instead of disappearing with their rows.
 */
export type UsageSummary = {
  chars: number
  /** Whole prompt: uncached input plus cache reads and writes. */
  input: number
  /** The part of `input` served from the prompt cache. */
  cacheRead: number
  output: number
  /** Undefined when a step used tokens but no cost could be found or estimated. */
  cost: number | undefined
  /** Whether any part of the cost came from an estimate rather than the harness. */
  costEstimated: boolean
  tools: number
  turns: number
  hasTokens: boolean
}

export type SummarizeOptions = {
  /** Resolve a step's cost from model prices. Omit to use the reported cost. */
  estimateCost?: (step: ClaraThreadMessageAssistant) => number | undefined
}

export function summarizeSteps(
  steps: ClaraThreadMessageAssistant[],
  options: SummarizeOptions = {}
): UsageSummary {
  let chars = 0
  let input = 0
  let cacheRead = 0
  let output = 0
  let cost = 0
  let costEstimated = false
  let costUnavailable = false
  let tools = 0
  let hasTokens = false

  for (const step of steps) {
    for (const part of step.content) {
      if (part.type === 'reasoning') chars += part.text.length
      else if (part.type === 'tool') tools += 1
    }
    if (step.tokens) {
      hasTokens = true
      input += tokensContextTokens(step.tokens) ?? 0
      cacheRead += step.tokens.cache.read
      output += step.tokens.output
    }

    const stepHasUsage = hasTokenUsage(step.tokens) || (step.cost ?? 0) > 0
    if (options.estimateCost) {
      if (!stepHasUsage) continue
      const resolved = resolveDisplayCost({
        reported: step.cost,
        estimate: !((step.cost ?? 0) > 0) ? options.estimateCost(step) : undefined,
        estimateMissing: true,
        hasUsage: true,
      })
      if (resolved.status === 'unavailable') {
        costUnavailable = true
      } else {
        cost += resolved.value
        if (resolved.status === 'estimated') costEstimated = true
      }
    } else if ((step.cost ?? 0) > 0) {
      cost += step.cost ?? 0
    }
  }

  return {
    chars,
    input,
    cacheRead,
    output,
    cost: costUnavailable ? undefined : cost,
    costEstimated: costUnavailable ? false : costEstimated,
    tools,
    turns: steps.length,
    hasTokens,
  }
}

/**
 * Prompt and output tokens. Harnesses that cache the prompt report only a few
 * uncached input tokens, so `input` is the whole prompt and the cached share
 * sits beside it. The share rounds down so it reads 100% only when exact.
 */
export function formatTokenUsage(
  usage: Pick<UsageSummary, 'input' | 'cacheRead' | 'output'>
): string {
  const cached = usage.input > 0 ? Math.floor((usage.cacheRead / usage.input) * 100) : 0
  const share = cached > 0 ? ` (${cached}% cached)` : ''
  return `${formatTokens(usage.input)} in${share} · ${formatTokens(usage.output)} out`
}

/**
 * The muted footer line for a visible reply. It keeps the familiar token and
 * cost order, then adds the hidden-work counts that would otherwise be lost.
 */
export function formatUsageSummary(summary: UsageSummary): string {
  const parts: string[] = []
  if (summary.hasTokens || summary.input > 0 || summary.output > 0) {
    parts.push(formatTokenUsage(summary))
  }
  if (summary.cost !== undefined && (summary.cost > 0 || summary.costEstimated)) {
    parts.push(formatCost(summary.cost, { estimated: summary.costEstimated }))
  }
  if (summary.chars > 0) parts.push(`${formatCount(summary.chars)} chars`)
  parts.push(`${formatCount(summary.tools)} ${summary.tools === 1 ? 'tool' : 'tools'}`)
  parts.push(`${formatCount(summary.turns)} ${summary.turns === 1 ? 'turn' : 'turns'}`)
  return parts.join(' · ')
}
