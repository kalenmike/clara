import { useMemo } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { useModels } from '@/features/catalog/use-catalog'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { isModelVisible } from '@/features/models/visibility'

/**
 * The variants belong to the thread's current model, so the agent menu reads
 * the same harness catalog and visibility state as the model picker.
 */
export function useThreadVariants(thread: ClaraThread | undefined, harnessID: string | undefined) {
  const modelsQuery = useModels(harnessID)
  const { visibility } = useModelVisibility(harnessID)
  const modelID = thread?.model?.id
  const providerID = thread?.model?.providerID
  const currentModel = useMemo(
    () =>
      resolveCatalogModel(
        (modelsQuery.data ?? []).filter((model) => isModelVisible(model, visibility)),
        modelID && providerID ? { id: modelID, providerID } : undefined
      ),
    [modelID, modelsQuery.data, providerID, visibility]
  )

  return {
    variants: currentModel?.variants ?? [],
  }
}
