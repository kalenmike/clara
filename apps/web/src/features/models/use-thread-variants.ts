import { useMemo } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { useModels } from '@/features/catalog/use-catalog'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { isModelVisible } from '@/features/models/visibility'

/**
 * The variants belong to the thread's current model, so the agent menu reads
 * the same harness catalog and visibility state as the model picker.
 */
export function useThreadVariants(thread: ClaraThread | undefined, harnessID: string | undefined) {
  const modelsQuery = useModels(harnessID)
  const { visibility } = useModelVisibility(harnessID)
  const currentModel = useMemo(
    () =>
      (modelsQuery.data ?? [])
        .filter((model) => isModelVisible(model, visibility))
        .find(
          (model) =>
            model.modelID === thread?.model?.id && model.providerID === thread?.model?.providerID
        ),
    [modelsQuery.data, thread?.model?.id, thread?.model?.providerID, visibility]
  )

  return {
    variants: currentModel?.variants ?? [],
  }
}
