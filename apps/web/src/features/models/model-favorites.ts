import type {
  ClaraHarnessConnection,
  ClaraModel,
  ClaraModelFavorite,
  ClaraModelFavorites,
} from '@clara/api-contract'

/** One concrete adapter connection and catalog model copy. */
export type ModelOption = {
  harness: ClaraHarnessConnection
  model: ClaraModel
}

export type ResolvedModelFavorite = {
  favorite: ClaraModelFavorite
  key: string
  /** The chosen copy, preferring the current/target connection. */
  option: ModelOption
  /** Every eligible copy that exposes this favorite. */
  copies: ModelOption[]
}

/** The favorite identity named by a concrete model copy. */
export function modelFavoriteFor(
  harness: Pick<ClaraHarnessConnection, 'kind'>,
  model: Pick<ClaraModel, 'providerID' | 'modelID'>
): ClaraModelFavorite {
  return {
    harnessKind: harness.kind,
    providerID: model.providerID,
    modelID: model.modelID,
  }
}

/** Trim the machine IDs before comparing or saving a favorite. */
export function normalizeModelFavorite(favorite: ClaraModelFavorite): ClaraModelFavorite {
  return {
    harnessKind: favorite.harnessKind.trim(),
    providerID: favorite.providerID.trim(),
    modelID: favorite.modelID.trim(),
  }
}

/** A stable local key for deduplicating the exact identity triple. */
export function modelFavoriteKey(
  favorite: Pick<ClaraModelFavorite, 'harnessKind' | 'providerID' | 'modelID'>
): string {
  return JSON.stringify([favorite.harnessKind, favorite.providerID, favorite.modelID])
}

/** Trim and deduplicate favorites by their exact identity triple. */
export function normalizeModelFavorites(
  favorites: readonly ClaraModelFavorite[]
): ClaraModelFavorite[] {
  const seen = new Set<string>()
  const result: ClaraModelFavorite[] = []
  for (const favorite of favorites) {
    const normalized = normalizeModelFavorite(favorite)
    if (!normalized.harnessKind || !normalized.providerID || !normalized.modelID) continue
    const key = modelFavoriteKey(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(normalized)
  }
  return result
}

export function modelFavoriteKeys(favorites: readonly ClaraModelFavorite[]): Set<string> {
  return new Set(normalizeModelFavorites(favorites).map(modelFavoriteKey))
}

/** Filter the regular list by harness kind; undefined keeps every harness. */
export function modelOptionsForKind(
  options: readonly ModelOption[],
  kind: string | undefined
): ModelOption[] {
  return kind ? options.filter((option) => option.harness.kind === kind) : [...options]
}

/**
 * Match stored favorites to the models currently usable in this picker. Each
 * favorite appears once, resolving to a deterministic concrete copy that
 * prefers the current or target harness connection. Favorites with no eligible
 * copy are omitted, but stay stored on the hub.
 */
export function resolveModelFavorites({
  favorites,
  options,
  currentHarnessID,
}: {
  favorites: readonly ClaraModelFavorite[]
  options: readonly ModelOption[]
  currentHarnessID?: string
}): ResolvedModelFavorite[] {
  const copiesByFavorite = new Map<string, ModelOption[]>()
  for (const option of options) {
    const key = modelFavoriteKey(modelFavoriteFor(option.harness, option.model))
    const copies = copiesByFavorite.get(key)
    if (copies) copies.push(option)
    else copiesByFavorite.set(key, [option])
  }

  const resolved: ResolvedModelFavorite[] = []
  for (const favorite of normalizeModelFavorites(favorites)) {
    const key = modelFavoriteKey(favorite)
    const copies = copiesByFavorite.get(key)
    if (!copies || copies.length === 0) continue
    const preferred =
      (currentHarnessID
        ? copies.find((option) => option.harness.harnessID === currentHarnessID)
        : undefined) ?? copies[0]!
    resolved.push({ favorite, key, option: preferred, copies })
  }
  return resolved
}

/** Apply one optimistic add/remove without touching the rest of the list. */
export function withModelFavorite(
  state: ClaraModelFavorites | undefined,
  favorite: ClaraModelFavorite,
  favorited: boolean
): ClaraModelFavorites {
  const normalized = normalizeModelFavorite(favorite)
  const key = modelFavoriteKey(normalized)
  const rest = normalizeModelFavorites(state?.favorites ?? []).filter(
    (item) => modelFavoriteKey(item) !== key
  )
  const favorites = favorited ? [...rest, normalized] : rest
  return state ? { ...state, favorites } : { favorites }
}
