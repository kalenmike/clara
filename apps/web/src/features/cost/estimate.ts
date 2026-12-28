import type {
  ClaraModelCost,
  ClaraModel,
  ClaraThreadMessageAssistant,
  ClaraThreadMessage,
  ClaraTokenUsage,
} from '@clara/api-contract'
import { resolveCatalogModel } from '@/features/models/model-resolution'

export type ModelRefLike = { id: string; providerID: string }

export type CostDisplaySource = 'actual' | 'estimated'

export type DisplayCost =
  | { status: 'actual'; value: number }
  | { status: 'estimated'; value: number }
  | { status: 'unavailable' }

export type ResolveDisplayCostInput = {
  /** The cost the harness reported, or undefined when it did not report one. */
  reported: number | undefined
  /** A harness or catalog estimate, used only when the reported cost is not positive. */
  estimate?: number
  /** Whether to estimate when the reported cost is zero or missing. */
  estimateMissing: boolean
  /** Whether the item used tokens, so a missing estimate should be unavailable. */
  hasUsage?: boolean
}

const PER_MILLION_TOKENS = 1_000_000

export function findModel(
  models: readonly ClaraModel[] | undefined,
  model: ModelRefLike | undefined
): ClaraModel | undefined {
  return resolveCatalogModel(models, model)
}

/** The context size the harness uses to choose a pricing tier. */
export function tokensContextTokens(tokens: ClaraTokenUsage | undefined): number | undefined {
  if (!tokens) return undefined
  return tokens.input + tokens.cache.read + tokens.cache.write
}

/**
 * Pick the price entry for one request. The harness applies the highest context
 * tier whose size is strictly exceeded and falls back to the base entry below
 * every tier. Entries without a tier are base prices.
 */
export function selectCostTier(
  costs: readonly ClaraModelCost[] | undefined,
  contextTokens: number
): ClaraModelCost | undefined {
  if (!costs || costs.length === 0) return undefined

  const tiered = costs
    .filter((cost) => cost.tier?.type === 'context' && contextTokens > cost.tier.size)
    .sort((a, b) => (b.tier?.size ?? 0) - (a.tier?.size ?? 0))

  return (
    tiered[0] ??
    costs.find((cost) => !cost.tier) ??
    [...costs].sort((a, b) => (a.tier?.size ?? 0) - (b.tier?.size ?? 0))[0]
  )
}

/**
 * Recreate the harness's calculated cost from token counts and a model's prices.
 * Reasoning tokens are charged at the output rate. Callers that estimate a
 * whole thread can pass the latest request's context size so tiered pricing
 * does not treat the thread total as one huge request.
 */
export function estimateUsageCost(
  tokens: ClaraTokenUsage | undefined,
  model: Pick<ClaraModel, 'cost'> | undefined,
  options: { tierContextTokens?: number } = {}
): number | undefined {
  if (!tokens || !model) return undefined

  const contextTokens = options.tierContextTokens ?? tokensContextTokens(tokens) ?? 0
  const cost = selectCostTier(model.cost, contextTokens)
  if (!cost) return undefined

  const value =
    tokens.input * cost.input +
    tokens.output * cost.output +
    tokens.reasoning * cost.output +
    tokens.cache.read * (cost.cache?.read ?? 0) +
    tokens.cache.write * (cost.cache?.write ?? 0)

  return Number.isFinite(value) ? Math.max(0, value) / PER_MILLION_TOKENS : undefined
}

/** Estimate one assistant step from its own tokens and model. */
export function estimateStepCost(
  step: Pick<ClaraThreadMessageAssistant, 'tokens' | 'model'>,
  models: readonly ClaraModel[] | undefined
): number | undefined {
  return estimateUsageCost(step.tokens, findModel(models, step.model))
}

/** Estimate a thread from its aggregate tokens and current model. */
export function estimateThreadCost(
  tokens: ClaraTokenUsage | undefined,
  model: ModelRefLike | undefined,
  models: readonly ClaraModel[] | undefined,
  options: { tierContextTokens?: number } = {}
): number | undefined {
  return estimateUsageCost(tokens, findModel(models, model), options)
}

/** The latest request's context size, used to choose a thread price tier. */
export function latestContextTokens(
  messages: readonly ClaraThreadMessage[] | undefined
): number | undefined {
  if (!messages) return undefined
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.type === 'assistant' && message.tokens) return tokensContextTokens(message.tokens)
  }
  return undefined
}

/** The model on the newest assistant step, used when the thread has no model. */
export function latestAssistantModel(
  messages: readonly ClaraThreadMessage[] | undefined
): ModelRefLike | undefined {
  if (!messages) return undefined
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.type === 'assistant' && message.model?.id) return message.model
  }
  return undefined
}

/** Whether any token count was reported. */
export function hasTokenUsage(tokens: ClaraTokenUsage | undefined): boolean {
  if (!tokens) return false
  return (
    tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write > 0
  )
}

/**
 * A positive reported cost always wins. When it is zero or absent, the estimate
 * is used if estimating is enabled. An item with usage that has neither a
 * reported cost nor an estimate is unavailable; an item with no usage keeps a
 * zero reported cost so a fresh thread does not look broken.
 */
export function resolveDisplayCost(input: ResolveDisplayCostInput): DisplayCost {
  const { reported, estimate, estimateMissing, hasUsage = false } = input

  if (reported !== undefined && reported > 0) {
    return { status: 'actual', value: reported }
  }

  if (estimateMissing) {
    if (estimate !== undefined && Number.isFinite(estimate)) {
      return { status: 'estimated', value: Math.max(0, estimate) }
    }
    if (hasUsage || reported === undefined) return { status: 'unavailable' }
  }

  if (reported === undefined) return { status: 'unavailable' }
  return { status: 'actual', value: Math.max(0, reported) }
}
