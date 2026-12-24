import { useMemo } from 'react'
import type { ClaraModel, ClaraModelRef, ClaraModelVariant } from '@clara/api-contract'
import { useModels } from '@/features/catalog/use-catalog'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { isModelVisible } from '@/features/models/visibility'

const NONE: readonly ClaraModelVariant[] = []

/** A visible model of one harness with its variants, from the picker's catalog. */
export function useModelVariants(
  harnessID: string | undefined,
  ref: ClaraModelRef | undefined
): { model: ClaraModel | undefined; variants: readonly ClaraModelVariant[] } {
  const modelsQuery = useModels(harnessID)
  const { visibility } = useModelVisibility(harnessID)
  const model = useMemo(
    () =>
      resolveCatalogModel(
        (modelsQuery.data ?? []).filter((item) => isModelVisible(item, visibility)),
        ref
      ),
    [modelsQuery.data, ref, visibility]
  )
  const variants = model?.variants ?? NONE
  // Some harnesses list only the alternatives; keep a way back to the default.
  const complete =
    variants.length === 0 || variants.some((item) => item.id === 'default')
      ? variants
      : [{ id: 'default' }, ...variants]
  return { model, variants: complete }
}
