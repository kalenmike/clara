import { useMemo, useSyncExternalStore } from 'react'
import type { ClaraHarnessConnection } from '@clara/api-contract'
import { useModelsForHarnessDetails } from '@/features/catalog/use-catalog'
import { buildHarnessModelOptions, type HarnessModelOption } from '@/features/models/harness-models'
import { readHiddenModels, subscribeHiddenModels } from '@/features/models/visibility'

export function useHarnessModelOptions(
  harnesses: readonly ClaraHarnessConnection[],
  kind?: string
): {
  options: HarnessModelOption[]
  pending: boolean
  failed: boolean
  refetch: () => void
} {
  const harnessIDs = useMemo(
    () => [...new Set(harnesses.map((harness) => harness.harnessID))],
    [harnesses]
  )
  const catalogs = useModelsForHarnessDetails(harnessIDs)
  const hidden = useSyncExternalStore(subscribeHiddenModels, readHiddenModels, readHiddenModels)

  const options = useMemo(
    () => buildHarnessModelOptions({ harnesses, catalogs, hidden, kind }),
    [catalogs, harnesses, hidden, kind]
  )
  const results = harnessIDs.map((harnessID) => catalogs.get(harnessID))

  return {
    options,
    pending: results.some((result) => result?.isPending),
    failed: results.some((result) => result?.isError),
    refetch: () => {
      for (const result of results) result?.refetch()
    },
  }
}
