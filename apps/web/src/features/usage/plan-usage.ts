import type { ClaraModel, ClaraPlanUsage, ClaraThread } from '@clara/api-contract'

/**
 * Keep plan usage only when the thread's model draws on that plan. A thread
 * without a model runs the harness default, whose provider is only certain
 * when the harness serves a single one.
 */
export function planUsageForThread(
  usage: ClaraPlanUsage | null | undefined,
  thread: Pick<ClaraThread, 'model'> | undefined,
  models: readonly Pick<ClaraModel, 'providerID'>[] | undefined
): ClaraPlanUsage | undefined {
  if (!usage || !thread || usage.windows.length === 0) return undefined
  const matches = thread.model
    ? thread.model.providerID === usage.providerID
    : Boolean(models?.length) && models!.every((model) => model.providerID === usage.providerID)
  return matches ? usage : undefined
}
