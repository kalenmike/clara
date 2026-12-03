import { useMemo } from 'react'
import type { ClaraSession } from '@clara/api-contract'
import { useModels } from '@/features/catalog/use-catalog'
import { useSwitchModel } from '@/features/chat/use-chat'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { isModelVisible } from '@/features/models/visibility'

/**
 * The variants belong to the session's current model, so the agent menu reads
 * the same harness catalog and visibility state as the model picker.
 */
export function useSessionVariants(
  session: ClaraSession | undefined,
  harnessID: string | undefined
) {
  const modelsQuery = useModels(harnessID)
  const { visibility } = useModelVisibility(harnessID)
  const switchModel = useSwitchModel(session?.id ?? '')
  const currentModel = useMemo(
    () =>
      (modelsQuery.data ?? [])
        .filter((model) => isModelVisible(model, visibility))
        .find(
          (model) =>
            model.modelID === session?.model?.id && model.providerID === session?.model?.providerID
        ),
    [modelsQuery.data, session?.model?.id, session?.model?.providerID, visibility]
  )

  const selectVariant = (variantID: string) => {
    if (!currentModel) return
    switchModel.mutate({
      id: currentModel.modelID,
      providerID: currentModel.providerID,
      variant: variantID === 'default' ? undefined : variantID,
    })
  }

  return {
    variants: currentModel?.variants ?? [],
    currentVariant: session?.model?.variant ?? 'default',
    selectVariant,
  }
}
