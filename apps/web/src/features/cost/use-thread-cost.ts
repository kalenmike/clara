import type { ClaraModel, ClaraThread } from '@clara/api-contract'
import { useModels } from '@/features/catalog/use-catalog'
import type { ChatSnapshot } from '@clara/sdk'
import {
  estimateThreadCost,
  hasTokenUsage,
  latestAssistantModel,
  latestContextTokens,
  resolveDisplayCost,
  type DisplayCost,
} from '@/features/cost/estimate'
import { useCostDisplay } from '@/features/cost/use-cost-display'

type ThreadCostSnapshot = Pick<ChatSnapshot, 'cost' | 'tokens' | 'messages'>

export type ThreadCostInput = {
  thread: ClaraThread | undefined
  snapshot: ThreadCostSnapshot
  models: readonly ClaraModel[] | undefined
  estimateMissing: boolean
}

/**
 * The harness whose model catalog prices estimate this thread. A thread that
 * records its harness always wins; the fallback only covers older payloads.
 */
export function costHarnessID(
  thread: Pick<ClaraThread, 'harnessID'> | undefined,
  fallback?: string
): string | undefined {
  return thread?.harnessID ?? fallback
}

/**
 * The thread-level cost. A positive reported cost always wins. When it is zero
 * or missing and estimating is enabled, the harness estimate is preferred and
 * the model catalog fills the gap. Thread info is the only surface that shows
 * an unavailable cost.
 */
export function resolveThreadCost({
  thread,
  snapshot,
  models,
  estimateMissing,
}: ThreadCostInput): DisplayCost {
  const reported =
    thread?.costReported === undefined
      ? snapshot.cost || thread?.cost
      : thread.costReported
        ? thread.cost
        : undefined
  const tokens = snapshot.tokens ?? thread?.tokens
  const usage = hasTokenUsage(tokens)
  const model = thread?.model ?? latestAssistantModel(snapshot.messages)
  const estimate =
    estimateMissing && !(reported !== undefined && reported > 0)
      ? (thread?.estimatedCost ??
        (usage
          ? estimateThreadCost(tokens, model, models, {
              tierContextTokens: latestContextTokens(snapshot.messages) ?? 0,
            })
          : undefined))
      : undefined

  return resolveDisplayCost({
    reported,
    estimate,
    estimateMissing,
    hasUsage: usage,
  })
}

export function useThreadCost(
  thread: ClaraThread | undefined,
  snapshot: ThreadCostSnapshot,
  harnessID?: string
): DisplayCost {
  const { estimateMissing } = useCostDisplay()
  const modelsQuery = useModels(costHarnessID(thread, harnessID))

  return resolveThreadCost({
    thread,
    snapshot,
    models: modelsQuery.data,
    estimateMissing,
  })
}
