import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  claraRoutingCatalogSchema,
  claraRoutingDefaultsSchema,
  claraRoutingUpdateSchema,
} from '@clara/api-contract'
import { readRoutingFailure, type RoutingService } from '../../routing/service.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses } from '../schemas.ts'

const MAX_ADAPTER_ID_LENGTH = 200

const routingQuery = z.object({
  workspace: z.string().optional(),
})

const catalogQuery = z.object({
  adapterId: z.string().optional(),
})

export function registerRoutingRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  function service(): RoutingService {
    const current = deps.routing?.()
    if (!current) {
      throw new ApiRequestError(503, 'routing_unavailable', 'Engine routing is unavailable')
    }
    return current
  }

  app.get(
    '/v1/routing',
    describeRoute({
      tags: ['routing'],
      operationId: 'getRouting',
      summary: 'Read engine routing defaults and scoped overrides',
      responses: responses(jsonResponse(resolver(claraRoutingDefaultsSchema), 'Routing defaults')),
    }),
    validator('query', routingQuery),
    async (c) => {
      const { workspace } = c.req.valid('query')
      const data = await mapRoutingErrors(() => service().read(workspace))
      return c.json(data)
    }
  )

  app.put(
    '/v1/routing',
    describeRoute({
      tags: ['routing'],
      operationId: 'updateRouting',
      summary: 'Update or clear one engine routing scope',
      responses: responses(jsonResponse(resolver(claraRoutingDefaultsSchema), 'Routing defaults')),
    }),
    validator('json', claraRoutingUpdateSchema),
    async (c) => {
      const input = c.req.valid('json')
      const data = await mapRoutingErrors(() => service().update(input))
      return c.json(data)
    }
  )

  app.get(
    '/v1/routing/catalog',
    describeRoute({
      tags: ['routing'],
      operationId: 'getRoutingCatalog',
      summary: 'Load the provider and model catalog for one harness kind',
      responses: responses(jsonResponse(resolver(claraRoutingCatalogSchema), 'Routing catalog')),
    }),
    validator('query', catalogQuery),
    async (c) => {
      const adapterId = c.req.valid('query').adapterId?.trim()
      if (!adapterId || adapterId.length > MAX_ADAPTER_ID_LENGTH) {
        throw new ApiRequestError(400, 'invalid_query', 'A valid adapterId is required')
      }
      const data = await mapRoutingErrors(() => service().catalog(adapterId))
      return c.json(data)
    }
  )
}

async function mapRoutingErrors<T>(operation: () => Promise<T> | T): Promise<T> {
  try {
    return await operation()
  } catch (cause) {
    if (cause instanceof ApiRequestError) throw cause
    const failure = readRoutingFailure(cause)
    if (failure) throw new ApiRequestError(failure.status, failure.code, failure.message)
    throw cause
  }
}
