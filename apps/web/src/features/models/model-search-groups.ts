import { scoreModelSearch, type ModelSearchDocument } from '@/features/models/model-search'

type ModelGroup<T> = {
  provider: string
  models: T[]
}

/**
 * Filter and rank provider groups with the explicit model search. Every group
 * keeps only matching models, best matches first; matching groups move ahead
 * of the rest while unmatched groups disappear. An empty query leaves the
 * supplied order untouched, including the picker's pinned provider.
 */
export function searchModelGroups<T>(
  groups: readonly ModelGroup<T>[],
  query: string,
  documentFor: (model: T) => ModelSearchDocument
): ModelGroup<T>[] {
  const matched: Array<ModelGroup<T> & { score: number; order: number }> = []

  for (const [order, group] of groups.entries()) {
    const scored: Array<{ model: T; score: number; index: number }> = []
    for (const [index, model] of group.models.entries()) {
      const score = scoreModelSearch(query, documentFor(model))
      if (score !== null) scored.push({ model, score, index })
    }
    if (scored.length === 0) continue

    scored.sort((a, b) => b.score - a.score || a.index - b.index)
    matched.push({
      provider: group.provider,
      models: scored.map((entry) => entry.model),
      score: scored[0]!.score,
      order,
    })
  }

  matched.sort((a, b) => b.score - a.score || a.order - b.order)
  return matched.map(({ provider, models }) => ({ provider, models }))
}
