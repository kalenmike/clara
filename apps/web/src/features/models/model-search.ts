/**
 * Deterministic prefix search for the model picker.
 *
 * Fields and queries are lowercased and split into words at non-alphanumeric
 * separators and letter/number boundaries, so `gpt5` and `gpt-5` both become
 * `gpt`, `5`. A query word matches only when it prefixes a word in one field.
 * Letters are never matched across a field, across fields, or across
 * concatenated metadata. Every query word must match somewhere, though
 * different words may match different fields.
 */

export type ModelSearchField =
  'name' | 'modelID' | 'providerID' | 'harnessLabel' | 'harnessKind' | 'host'

export type ModelSearchDocument = {
  [Field in ModelSearchField]?: string | null
}

export type ModelSearchWeights = Record<ModelSearchField, number>

/**
 * Default field priorities. Higher scores are better, and the gap between
 * adjacent fields is larger than the bounded tie-break bonuses below, so field
 * priority always wins within a query token.
 */
export const DEFAULT_MODEL_SEARCH_WEIGHTS: Readonly<ModelSearchWeights> = Object.freeze({
  name: 600,
  modelID: 500,
  providerID: 400,
  harnessLabel: 300,
  harnessKind: 200,
  host: 100,
})

const MODEL_SEARCH_FIELDS: readonly ModelSearchField[] = [
  'name',
  'modelID',
  'providerID',
  'harnessLabel',
  'harnessKind',
  'host',
]

const EXACT_WORD_BONUS = 50
const EARLIER_WORD_BONUS = 20
const WORD_PATTERN = /[\p{L}\p{M}]+|\p{N}+/gu

type SearchField = {
  weight: number
  words: readonly string[]
}

function searchWords(value: string | null | undefined): string[] {
  if (!value) return []
  return value.toLowerCase().match(WORD_PATTERN) ?? []
}

function scoreToken(token: string, fields: readonly SearchField[]): number | null {
  let best: number | null = null
  for (const field of fields) {
    for (const [index, word] of field.words.entries()) {
      if (!word.startsWith(token)) continue
      const score =
        field.weight +
        (word === token ? EXACT_WORD_BONUS : 0) +
        Math.max(0, EARLIER_WORD_BONUS - index)
      if (best === null || score > best) best = score
    }
  }
  return best
}

/**
 * Score a structured model search document against the query.
 *
 * Returns `0` for an empty (or separator-only) query, a positive score where
 * higher is a better match, or `null` when any query word has no prefix match.
 * The caller owns sorting and decides how tied scores are ordered.
 */
export function scoreModelSearch(
  query: string,
  document: ModelSearchDocument,
  weights: Partial<ModelSearchWeights> = {}
): number | null {
  const queryWords = searchWords(query)
  if (queryWords.length === 0) return 0

  const activeWeights = { ...DEFAULT_MODEL_SEARCH_WEIGHTS, ...weights }
  const fields: SearchField[] = []
  for (const field of MODEL_SEARCH_FIELDS) {
    const words = searchWords(document[field])
    if (words.length === 0) continue
    fields.push({ weight: activeWeights[field], words })
  }

  let total = 0
  for (const token of queryWords) {
    const tokenScore = scoreToken(token, fields)
    if (tokenScore === null) return null
    total += tokenScore
  }
  return total
}
