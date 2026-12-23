import { useQuery } from '@tanstack/react-query'
import type { ClaraPlanUsage, ClaraThread } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { useModels } from '@/features/catalog/use-catalog'
import { harnessSupports } from '@/features/harness/capabilities'
import { useHarnesses } from '@/features/spaces/use-spaces'
import { planUsageForThread } from '@/features/usage/plan-usage'

/**
 * Subscription usage for the plan this thread draws on. Undefined when the
 * harness cannot report it, the account has no plan, or the thread's model
 * belongs to another provider.
 */
export function usePlanUsage(thread: ClaraThread | undefined): ClaraPlanUsage | undefined {
  const { client } = useClaraConnection()
  const harnessID = thread?.harnessID
  const directory = thread?.location.directory
  const harness = useHarnesses().data?.find((item) => item.harnessID === harnessID)
  const models = useModels(harnessID).data
  const usage = useQuery({
    queryKey: queryKeys.planUsage(directory, harnessID),
    queryFn: ({ signal }) =>
      client!.usage.get({ harnessID: harnessID!, location: { directory } }, { signal }),
    enabled: Boolean(client && harnessID && harnessSupports(harness, 'usage')),
    select: (result) => result.data,
    staleTime: 60_000,
    retry: false,
  }).data

  return planUsageForThread(usage, thread, models)
}
