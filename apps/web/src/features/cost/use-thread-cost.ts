import type { ClaraThread } from '@clara/api-contract'
import { useModels } from '@/features/catalog/use-catalog'
import type { ChatSnapshot } from '@clara/sdk'
import {
  estimateThreadCost,
  latestAssistantModel,
  latestContextTokens,
  resolveDisplayCost,
  type DisplayCost,
} from '@/features/cost/estimate'
import { useCostDisplay } from '@/features/cost/use-cost-display'

type ThreadCostSnapshot = Pick<ChatSnapshot, 'cost' | 'tokens' | 'messages'>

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
 * The thread-level cost in the selected display mode. Estimated mode uses the
 * thread total and the latest request's context size so tiered pricing does
 * not price the whole thread as one huge request.
 */
export function useThreadCost(
  thread: ClaraThread | undefined,
  snapshot: ThreadCostSnapshot,
  harnessID?: string
): DisplayCost {
  const { source } = useCostDisplay()
  const modelsQuery = useModels(costHarnessID(thread, harnessID))

  const actual =
    thread?.costReported === undefined
      ? snapshot.cost || thread?.cost
      : thread.costReported
        ? thread.cost
        : undefined
  const tokens = snapshot.tokens ?? thread?.tokens
  const model = thread?.model ?? latestAssistantModel(snapshot.messages)
  const unpriced =
    thread?.costReported === false &&
    !modelsQuery.data?.some(
      (entry) =>
        entry.providerID === model?.providerID && entry.id === model?.id && entry.cost.length > 0
    )
  const estimated =
    thread?.estimatedCost ??
    (source === 'estimated' && !unpriced
      ? estimateThreadCost(tokens, model, modelsQuery.data, {
          tierContextTokens: latestContextTokens(snapshot.messages) ?? 0,
        })
      : undefined)

  return resolveDisplayCost(
    actual,
    estimated,
    actual === undefined && thread?.estimatedCost !== undefined ? 'estimated' : source
  )
}
