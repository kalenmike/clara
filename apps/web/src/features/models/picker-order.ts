type ModelPickerGroup<T> = {
  provider: string
  models: T[]
}

export type PinnedModel = {
  /** Pin one adapter when two harnesses expose the same provider and model. */
  harnessID?: string
  providerID: string
  modelID: string
}

/**
 * Group models by provider for the picker. The selected model's provider and
 * model move to the top; everything else keeps the catalog order with
 * providers sorted by ID. Callers pass a selection captured when the picker
 * opened so choosing another model does not reorder the open list.
 */
export function orderModelGroups<
  T extends { harnessID?: string; providerID: string; modelID: string },
>(models: readonly T[], pinned: PinnedModel | null): ModelPickerGroup<T>[] {
  const groups = new Map<string, T[]>()
  for (const model of models) {
    const list = groups.get(model.providerID) ?? []
    list.push(model)
    groups.set(model.providerID, list)
  }

  const entries = Array.from(groups, ([provider, items]) => ({ provider, models: items }))
  entries.sort((a, b) => a.provider.localeCompare(b.provider))
  if (!pinned) return entries

  const groupIndex = entries.findIndex((group) => group.provider === pinned.providerID)
  if (groupIndex < 0) return entries
  const group = entries[groupIndex]
  if (!group) return entries

  const modelIndex = group.models.findIndex(
    (model) =>
      model.modelID === pinned.modelID &&
      (!pinned.harnessID || model.harnessID === pinned.harnessID)
  )
  if (modelIndex < 0) return entries

  if (modelIndex > 0) {
    const [model] = group.models.splice(modelIndex, 1)
    if (model) group.models.unshift(model)
  }

  if (groupIndex > 0) {
    entries.splice(groupIndex, 1)
    entries.unshift(group)
  }

  return entries
}
