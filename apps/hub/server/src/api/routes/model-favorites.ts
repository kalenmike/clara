import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { claraModelFavoritesSchema, claraModelFavoritesUpdateSchema } from '@clara/api-contract'
import { ModelFavoritesLimitError } from '../../models/favorites.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { invalidBodyHook } from '../validation.ts'
import { errorResponse, jsonResponse, responses } from '../schemas.ts'

export function registerModelFavoriteRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  function store() {
    const current = deps.modelFavorites?.()
    if (!current) {
      throw new ApiRequestError(
        503,
        'model_favorites_unavailable',
        'Model favorites are not available on this hub.'
      )
    }
    return current
  }

  app.get(
    '/v1/model-favorites',
    describeRoute({
      tags: ['catalog'],
      operationId: 'getModelFavorites',
      summary: 'List the hub-owned favorite models',
      responses: responses(jsonResponse(resolver(claraModelFavoritesSchema), 'Favorite models')),
    }),
    (c) => c.json(store().list())
  )

  app.patch(
    '/v1/model-favorites',
    describeRoute({
      tags: ['catalog'],
      operationId: 'updateModelFavorites',
      summary: 'Idempotently add and remove favorite models',
      responses: {
        ...responses(jsonResponse(resolver(claraModelFavoritesSchema), 'Favorite models')),
        400: errorResponse,
      },
    }),
    validator('json', claraModelFavoritesUpdateSchema, invalidBodyHook),
    (c) => {
      const input = c.req.valid('json')
      try {
        return c.json(store().update(input))
      } catch (cause) {
        if (cause instanceof ModelFavoritesLimitError) {
          throw new ApiRequestError(
            400,
            'model_favorites_limit',
            'Too many favorite models are stored on this hub.'
          )
        }
        throw cause
      }
    }
  )
}
