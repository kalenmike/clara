import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  claraRegistryCatalogSchema,
  claraRegistrySourceCreateSchema,
  claraRegistrySourceResponseSchema,
  claraRegistrySourcesSchema,
  claraRegistrySourceUpdateSchema,
} from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { optionalBooleanQuery } from '../query.ts'
import { jsonResponse, responses } from '../schemas.ts'
import type { RegistryService } from '../../registry/registry-service.ts'

const refreshQuery = z.object({ refresh: optionalBooleanQuery })

export function registerRegistryRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/registry-sources',
    describeRoute({
      tags: ['registry'],
      operationId: 'listRegistrySources',
      summary: 'List configured registry sources',
      description:
        'Returns every configured registry source with its last observed health, counts, and errors.',
      responses: responses(jsonResponse(resolver(claraRegistrySourcesSchema), 'Registry sources')),
    }),
    validator('query', refreshQuery),
    async (c) => {
      const { refresh } = c.req.valid('query')
      return c.json(await withRegistry(deps, (registry) => registry.sources(refresh === true)))
    }
  )

  app.post(
    '/v1/registry-sources',
    describeRoute({
      tags: ['registry'],
      operationId: 'createRegistrySource',
      summary: 'Add one registry source',
      description: 'Adds a source to the shared Clara config and returns the updated source list.',
      responses: responses(jsonResponse(resolver(claraRegistrySourcesSchema), 'Registry sources')),
    }),
    validator('json', claraRegistrySourceCreateSchema),
    async (c) => {
      const input = c.req.valid('json')
      return c.json(await withRegistry(deps, (registry) => registry.addSource(input)))
    }
  )

  app.get(
    '/v1/registry-sources/:id',
    describeRoute({
      tags: ['registry'],
      operationId: 'getRegistrySource',
      summary: 'Read one registry source',
      description: 'Returns one configured registry source and its last observed health.',
      responses: responses(
        jsonResponse(resolver(claraRegistrySourceResponseSchema), 'Registry source')
      ),
    }),
    async (c) => {
      const id = c.req.param('id')
      const result = await withRegistry(deps, (registry) => registry.sources(false))
      const source = result.sources.find((entry) => entry.id === id)
      if (!source) {
        throw new ApiRequestError(
          404,
          'registry_source_not_found',
          `No registry source named ${id}.`
        )
      }
      return c.json({ source })
    }
  )

  app.patch(
    '/v1/registry-sources/:id',
    describeRoute({
      tags: ['registry'],
      operationId: 'updateRegistrySource',
      summary: 'Update one registry source',
      description: 'Updates the supplied fields of one source and returns the updated source list.',
      responses: responses(jsonResponse(resolver(claraRegistrySourcesSchema), 'Registry sources')),
    }),
    validator('json', claraRegistrySourceUpdateSchema),
    async (c) => {
      const id = c.req.param('id')
      const input = c.req.valid('json')
      return c.json(await withRegistry(deps, (registry) => registry.updateSource(id, input)))
    }
  )

  app.delete(
    '/v1/registry-sources/:id',
    describeRoute({
      tags: ['registry'],
      operationId: 'deleteRegistrySource',
      summary: 'Delete one registry source',
      description:
        'Removes one source from the shared Clara config and returns the updated source list.',
      responses: responses(jsonResponse(resolver(claraRegistrySourcesSchema), 'Registry sources')),
    }),
    async (c) => {
      const id = c.req.param('id')
      return c.json(await withRegistry(deps, (registry) => registry.deleteSource(id)))
    }
  )

  app.post(
    '/v1/registry-sources/:id/check',
    describeRoute({
      tags: ['registry'],
      operationId: 'checkRegistrySource',
      summary: 'Check one registry source',
      description: 'Forces a fresh health check for one configured registry source.',
      responses: responses(
        jsonResponse(resolver(claraRegistrySourceResponseSchema), 'Registry source')
      ),
    }),
    async (c) => {
      const id = c.req.param('id')
      const source = await withRegistry(deps, (registry) => registry.checkSource(id, true))
      return c.json({ source })
    }
  )

  app.get(
    '/v1/registry/catalog',
    describeRoute({
      tags: ['registry'],
      operationId: 'getRegistryCatalog',
      summary: 'List verified registry packages',
      description:
        'Returns every verified package coordinate across the configured registry sources.',
      responses: responses(jsonResponse(resolver(claraRegistryCatalogSchema), 'Registry catalog')),
    }),
    validator('query', refreshQuery),
    async (c) => {
      const { refresh } = c.req.valid('query')
      return c.json(await withRegistry(deps, (registry) => registry.catalog(refresh === true)))
    }
  )
}

async function withRegistry<T>(
  deps: ApiDependencies,
  operation: (registry: RegistryService) => Promise<T>
): Promise<T> {
  const registry = deps.registry?.()
  if (!registry) {
    throw new ApiRequestError(503, 'registry_unavailable', 'The registry is not available.')
  }
  try {
    return await operation(registry)
  } catch (cause) {
    const failure = readRegistryFailure(cause)
    if (failure) {
      throw new ApiRequestError(failure.status, failure.code, failure.message)
    }
    throw cause
  }
}

type RegistryFailure = {
  status: number
  code: string
  message: string
}

function readRegistryFailure(cause: unknown): RegistryFailure | undefined {
  if (!cause || typeof cause !== 'object') return undefined
  const record = cause as { status?: unknown; code?: unknown; message?: unknown }
  if (
    typeof record.status !== 'number' ||
    !Number.isInteger(record.status) ||
    record.status < 400 ||
    record.status > 599 ||
    typeof record.code !== 'string' ||
    typeof record.message !== 'string'
  ) {
    return undefined
  }
  return { status: record.status, code: record.code, message: record.message }
}
