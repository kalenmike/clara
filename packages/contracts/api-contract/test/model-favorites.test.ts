import { describe, expect, it } from 'vitest'
import {
  CLARA_MODEL_FAVORITE_MAX_COUNT,
  CLARA_MODEL_FAVORITE_MAX_LENGTH,
  claraModelFavoriteKey,
  claraModelFavoriteSchema,
  claraModelFavoritesSchema,
  claraModelFavoritesUpdateSchema,
  normalizeClaraModelFavorite,
} from '../src/index.ts'

const favorite = {
  harnessKind: 'opencode',
  providerID: 'anthropic',
  modelID: 'claude-sonnet-4-5',
}

describe('model favorite contracts', () => {
  it('trims machine IDs and rejects empty or oversized parts', () => {
    expect(
      claraModelFavoriteSchema.parse({
        harnessKind: ' opencode ',
        providerID: ' anthropic ',
        modelID: ' claude-sonnet-4-5 ',
      })
    ).toEqual(favorite)
    expect(claraModelFavoriteSchema.safeParse({ ...favorite, harnessKind: '   ' }).success).toBe(
      false
    )
    expect(
      claraModelFavoriteSchema.safeParse({
        ...favorite,
        modelID: 'x'.repeat(CLARA_MODEL_FAVORITE_MAX_LENGTH + 1),
      }).success
    ).toBe(false)
  })

  it('validates the favorites list and idempotent update body', () => {
    expect(claraModelFavoritesSchema.parse({ favorites: [favorite] })).toEqual({
      favorites: [favorite],
    })
    expect(claraModelFavoritesUpdateSchema.parse({ add: [favorite] })).toEqual({
      add: [favorite],
    })
    expect(claraModelFavoritesUpdateSchema.parse({ remove: [favorite], add: [] })).toEqual({
      remove: [favorite],
      add: [],
    })
    expect(
      claraModelFavoritesUpdateSchema.safeParse({ add: [favorite], extra: true }).success
    ).toBe(false)
    expect(
      claraModelFavoritesUpdateSchema.safeParse({
        add: Array.from({ length: CLARA_MODEL_FAVORITE_MAX_COUNT + 1 }, () => favorite),
      }).success
    ).toBe(false)
  })

  it('keys the exact harness, provider, and model triplet', () => {
    const same = { ...favorite }
    const otherKind = { ...favorite, harnessKind: 'claude' }
    const otherProvider = { ...favorite, providerID: 'openai' }
    const otherModel = { ...favorite, modelID: 'claude-sonnet-4-5-20250929' }

    expect(claraModelFavoriteKey(favorite)).toBe(claraModelFavoriteKey(same))
    expect(claraModelFavoriteKey(favorite)).not.toBe(claraModelFavoriteKey(otherKind))
    expect(claraModelFavoriteKey(favorite)).not.toBe(claraModelFavoriteKey(otherProvider))
    expect(claraModelFavoriteKey(favorite)).not.toBe(claraModelFavoriteKey(otherModel))
    expect(normalizeClaraModelFavorite({ ...favorite, providerID: ' anthropic ' })).toEqual(
      favorite
    )
  })
})
