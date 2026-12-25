import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLARA_MODEL_FAVORITE_MAX_COUNT, type ClaraModelFavorites } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { ModelFavoritesStore } from '../src/models/favorites.ts'
import {
  closeDatabase,
  openDatabase,
  schemaVersion,
  SCHEMA_VERSION,
  type ClaraDatabase,
} from '../src/store/database.ts'

let dir: string
let db: ClaraDatabase

const favorite = {
  harnessKind: 'opencode',
  providerID: 'anthropic',
  modelID: 'claude-sonnet-4-5',
}
const other = {
  harnessKind: 'claude',
  providerID: 'anthropic',
  modelID: 'claude-sonnet-4-5',
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-model-favorites-'))
  db = openDatabase(join(dir, 'clara.db'))
})

afterEach(() => {
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

function createTestApi(withStore = true) {
  const harness = {
    configured: false,
    list: () => [],
    connection: () => undefined,
  } as unknown as HarnessManager
  const deps: ApiDependencies = {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    ...(withStore ? { modelFavorites: () => new ModelFavoritesStore(db) } : {}),
    log: () => undefined,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://clara.local${path}`, {
    ...init,
    headers: {
      authorization: 'Bearer secret',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...init.headers,
    },
  })
}

function patch(body: unknown): Request {
  return request('/v1/model-favorites', {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

describe('model favorites migration and store', () => {
  it('adds the model favorites table to a database at the previous schema', () => {
    const path = join(dir, 'legacy.db')
    const legacy = new Database(path)
    legacy.pragma('user_version = 42')
    legacy.close()

    const migrated = openDatabase(path)
    try {
      expect(schemaVersion(migrated)).toBe(SCHEMA_VERSION)
      const columns = migrated.prepare('PRAGMA table_info(model_favorites)').all() as Array<{
        name: string
      }>
      expect(columns.map((column) => column.name)).toEqual([
        'harness_kind',
        'provider_id',
        'model_id',
        'created_at',
      ])
      expect(new ModelFavoritesStore(migrated).list()).toEqual({ favorites: [] })
    } finally {
      closeDatabase(migrated)
    }
  })

  it('adds and removes idempotently, normalizes, and shares one list', () => {
    const store = new ModelFavoritesStore(db)
    expect(store.update({})).toEqual({ favorites: [] })
    expect(
      store.update({ add: [{ ...favorite, harnessKind: ' opencode ', modelID: ' model ' }] })
    ).toEqual({
      favorites: [{ ...favorite, modelID: 'model' }],
    })
    // Duplicate adds keep the original position and do not duplicate the row.
    expect(store.update({ add: [favorite, favorite] })).toEqual({
      favorites: [{ ...favorite, modelID: 'model' }, favorite],
    })
    expect(store.update({ remove: [other] })).toEqual({
      favorites: [{ ...favorite, modelID: 'model' }, favorite],
    })
    // A second store instance sees the same hub-owned list.
    expect(new ModelFavoritesStore(db).list()).toEqual({
      favorites: [{ ...favorite, modelID: 'model' }, favorite],
    })
    expect(store.update({ remove: [favorite, favorite] })).toEqual({
      favorites: [{ ...favorite, modelID: 'model' }],
    })
  })

  it('persists favorites across database reopen', () => {
    const path = join(dir, 'persist.db')
    const first = openDatabase(path)
    try {
      new ModelFavoritesStore(first).update({ add: [favorite] })
    } finally {
      closeDatabase(first)
    }
    const second = openDatabase(path)
    try {
      expect(new ModelFavoritesStore(second).list()).toEqual({ favorites: [favorite] })
    } finally {
      closeDatabase(second)
    }
  })

  it('caps the stored favorites at the contract limit', () => {
    const store = new ModelFavoritesStore(db)
    const favorites = Array.from({ length: CLARA_MODEL_FAVORITE_MAX_COUNT }, (_, index) => ({
      harnessKind: 'opencode',
      providerID: 'provider',
      modelID: `model-${index}`,
    }))
    expect(store.update({ add: favorites }).favorites).toHaveLength(CLARA_MODEL_FAVORITE_MAX_COUNT)
    expect(() => store.update({ add: [other] })).toThrow('at most')
    // Removing and adding in one update frees room for the new identity.
    expect(
      store.update({ remove: [favorites[0]!], add: [other] }).favorites.map((item) => item.modelID)
    ).toContain(other.modelID)
  })
})

describe('model favorites API', () => {
  it('reads and patches the shared list without any online harness', async () => {
    const api = createTestApi()

    const empty = await api.fetch(request('/v1/model-favorites'))
    expect(empty.status).toBe(200)
    expect(await empty.json()).toEqual({ favorites: [] })

    const added = await api.fetch(patch({ add: [favorite] }))
    expect(added.status).toBe(200)
    expect(await added.json()).toEqual({ favorites: [favorite] })

    const duplicate = await api.fetch(patch({ add: [favorite] }))
    expect(await duplicate.json()).toEqual({ favorites: [favorite] })

    const read = await api.fetch(request('/v1/model-favorites'))
    expect(((await read.json()) as ClaraModelFavorites).favorites).toEqual([favorite])

    const removed = await api.fetch(patch({ remove: [favorite, favorite] }))
    expect(removed.status).toBe(200)
    expect(await removed.json()).toEqual({ favorites: [] })
  })

  it('rejects malformed updates and keeps the stored list intact', async () => {
    const api = createTestApi()
    await api.fetch(patch({ add: [favorite] }))

    const unknown = await api.fetch(patch({ add: [favorite], extra: true }))
    expect(unknown.status).toBe(400)
    expect(await unknown.json()).toMatchObject({ error: { code: 'invalid_body' } })

    const emptyPart = await api.fetch(patch({ add: [{ ...favorite, modelID: '  ' }] }))
    expect(emptyPart.status).toBe(400)

    const tooMany = await api.fetch(
      patch({
        add: Array.from({ length: CLARA_MODEL_FAVORITE_MAX_COUNT + 1 }, () => favorite),
      })
    )
    expect(tooMany.status).toBe(400)

    expect(await (await api.fetch(request('/v1/model-favorites'))).json()).toEqual({
      favorites: [favorite],
    })
  })

  it('reports a missing store as unavailable', async () => {
    const response = await createTestApi(false).fetch(request('/v1/model-favorites'))
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      error: { code: 'model_favorites_unavailable' },
    })
  })
})
