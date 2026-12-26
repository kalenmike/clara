import type { ClaraThread } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { useModels } from '@/features/catalog/use-catalog'
import { latestContextTokens } from '@/features/cost/estimate'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import { contextPercent } from '@/lib/format'

export type ContextUsage = {
  used: number | undefined
  limit: number | undefined
  maxOutput: number | undefined
  /** Absent when the model limit is unknown, so nothing claims 0% used. */
  percent: number | undefined
}

/** How much of the model's context window the latest request filled. */
export function useContextUsage(
  thread: ClaraThread | undefined,
  snapshot: Pick<ChatSnapshot, 'messages' | 'tokens' | 'contextUsage'>
): ContextUsage {
  const modelsQuery = useModels(thread?.harnessID)
  const model = resolveCatalogModel(modelsQuery.data, thread?.model)
  const context = snapshot.contextUsage ?? thread?.contextUsage
  const used =
    context?.used ??
    latestContextTokens(snapshot.messages) ??
    (snapshot.tokens ?? thread?.tokens)?.input
  const limit = context?.limit ?? model?.limit.context
  return {
    used,
    limit,
    maxOutput: model?.limit.output,
    percent: limit ? contextPercent(used, limit) : undefined,
  }
}
