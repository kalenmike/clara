import type { ClaraModel, ClaraModelRef } from '@clara/api-contract'

type ModelRefIdentity = Pick<ClaraModelRef, 'id' | 'providerID'>

const CONTEXT_MARKER = /(?:\[[^\]]+\])+$/i
const SNAPSHOT_SUFFIX = /^(?:\d{8}|\d{4}-\d{2}-\d{2})$/
const MARKER_MATCH_SCORE = 25
const EXACT_NORMALIZED_SCORE = 1_000
const SNAPSHOT_EXTENSION_SCORE = 500

function contextMarker(value: string): string {
  return value.trim().match(CONTEXT_MARKER)?.[0].toLowerCase() ?? ''
}

function normalizeModelID(value: string): string {
  return value.trim().replace(CONTEXT_MARKER, '').toLowerCase()
}

function stripSnapshotSuffix(shorter: string, longer: string): number | undefined {
  if (!longer.startsWith(`${shorter}-`)) return undefined
  const suffix = longer.slice(shorter.length + 1)
  return SNAPSHOT_SUFFIX.test(suffix) ? shorter.length : undefined
}

/**
 * Compare a normalized catalog id or canonical id with the reference id.
 * Context-window markers like `[1m]` are ignored for matching, and a dated
 * snapshot may match its undated base in either direction. A matching marker
 * wins ties so a 1M row is preferred when the thread names one.
 */
function matchScore(
  field: string | undefined,
  referenceID: string,
  rawReferenceID: string
): number {
  if (!field) return -1
  const normalized = normalizeModelID(field)
  if (!normalized) return -1

  const markerScore =
    contextMarker(field) === contextMarker(rawReferenceID)
      ? MARKER_MATCH_SCORE
      : -MARKER_MATCH_SCORE

  if (normalized === referenceID) {
    return EXACT_NORMALIZED_SCORE + normalized.length + markerScore
  }

  if (normalized.length === referenceID.length) return -1
  const [shorter, longer] =
    normalized.length < referenceID.length ? [normalized, referenceID] : [referenceID, normalized]
  const specificity = stripSnapshotSuffix(shorter, longer)
  if (specificity === undefined) return -1
  return SNAPSHOT_EXTENSION_SCORE + specificity + markerScore
}

/**
 * Find the catalog row for a model reference. Providers must match exactly.
 * An exact `modelID` wins, then an exact `canonical` id, then a normalized
 * match on either field (ignoring trailing context markers and date snapshot
 * suffixes). Normalized matches prefer the most specific row.
 */
export function resolveCatalogModel(
  models: readonly ClaraModel[] | undefined,
  ref: ModelRefIdentity | undefined
): ClaraModel | undefined {
  if (!models || !ref?.id || !ref.providerID) return undefined

  const candidates = models.filter((model) => model.providerID === ref.providerID)
  if (candidates.length === 0) return undefined

  const exactModel = candidates.find((model) => model.modelID === ref.id)
  if (exactModel) return exactModel

  const exactCanonical = candidates.find((model) => model.canonical === ref.id)
  if (exactCanonical) return exactCanonical

  const referenceID = normalizeModelID(ref.id)
  if (!referenceID) return undefined

  let best: ClaraModel | undefined
  let bestScore = -1
  for (const model of candidates) {
    const score = Math.max(
      matchScore(model.modelID, referenceID, ref.id),
      matchScore(model.canonical, referenceID, ref.id)
    )
    if (score > bestScore) {
      best = model
      bestScore = score
    }
  }
  return bestScore >= 0 ? best : undefined
}
