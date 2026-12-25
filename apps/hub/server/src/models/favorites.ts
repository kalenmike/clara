import {
  CLARA_MODEL_FAVORITE_MAX_COUNT,
  claraModelFavoriteKey,
  normalizeClaraModelFavorite,
  type ClaraModelFavorite,
  type ClaraModelFavorites,
  type ClaraModelFavoritesUpdate,
} from '@clara/api-contract'
import type { ClaraDatabase } from '../store/database.ts'

export class ModelFavoritesLimitError extends Error {
  readonly limit: number

  constructor(limit = CLARA_MODEL_FAVORITE_MAX_COUNT) {
    super(`A hub can store at most ${limit} favorite models`)
    this.name = 'ModelFavoritesLimitError'
    this.limit = limit
  }
}

type ModelFavoriteRow = {
  harness_kind: string
  provider_id: string
  model_id: string
}

function toFavorite(row: ModelFavoriteRow): ClaraModelFavorite {
  return {
    harnessKind: row.harness_kind,
    providerID: row.provider_id,
    modelID: row.model_id,
  }
}

/**
 * Hub-owned favorite models shared by every paired client. The exact
 * `(harness kind, provider ID, model ID)` triple is stored without requiring
 * the harness or model catalog to be online.
 */
export class ModelFavoritesStore {
  private readonly db: ClaraDatabase

  constructor(db: ClaraDatabase) {
    this.db = db
  }

  list(): ClaraModelFavorites {
    const rows = this.db
      .prepare(
        `SELECT harness_kind, provider_id, model_id
           FROM model_favorites
          ORDER BY created_at, rowid`
      )
      .all() as ModelFavoriteRow[]
    return { favorites: rows.map(toFavorite) }
  }

  update(input: ClaraModelFavoritesUpdate): ClaraModelFavorites {
    const add = dedupe(input.add ?? [])
    const remove = dedupe(input.remove ?? [])

    const write = this.db.transaction((): ClaraModelFavorites => {
      const deleteFavorite = this.db.prepare(
        `DELETE FROM model_favorites
          WHERE harness_kind = ? AND provider_id = ? AND model_id = ?`
      )
      for (const favorite of remove) {
        deleteFavorite.run(favorite.harnessKind, favorite.providerID, favorite.modelID)
      }

      const exists = this.db.prepare(
        `SELECT 1
           FROM model_favorites
          WHERE harness_kind = ? AND provider_id = ? AND model_id = ?`
      )
      const insert = this.db.prepare(
        `INSERT INTO model_favorites
           (harness_kind, provider_id, model_id, created_at)
         VALUES (?, ?, ?, ?)`
      )
      const count = (): number =>
        (
          this.db.prepare('SELECT COUNT(*) AS count FROM model_favorites').get() as {
            count: number
          }
        ).count

      let total = count()
      const now = Date.now()
      for (const favorite of add) {
        if (exists.get(favorite.harnessKind, favorite.providerID, favorite.modelID) !== undefined) {
          continue
        }
        if (total >= CLARA_MODEL_FAVORITE_MAX_COUNT) throw new ModelFavoritesLimitError()
        insert.run(favorite.harnessKind, favorite.providerID, favorite.modelID, now)
        total += 1
      }
      return this.list()
    })
    return write()
  }
}

function dedupe(favorites: readonly ClaraModelFavorite[]): ClaraModelFavorite[] {
  const seen = new Set<string>()
  const result: ClaraModelFavorite[] = []
  for (const favorite of favorites) {
    const normalized = normalizeClaraModelFavorite(favorite)
    if (!normalized.harnessKind || !normalized.providerID || !normalized.modelID) continue
    const key = claraModelFavoriteKey(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(normalized)
  }
  return result
}
