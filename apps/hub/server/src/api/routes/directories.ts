import { describeRoute, resolver, validator } from 'hono-openapi'
import type { Hono } from 'hono'
import { z } from 'zod'
import { claraDirectoryListOutputSchema, claraDirectorySchema } from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { forwardDtoTo, parseClaraDirectory, parseClaraDirectoryList } from '../dto.ts'
import { query } from '../harness.ts'
import { requireHarnessContext } from '../harness-scope.ts'
import { jsonResponse, responses } from '../schemas.ts'

const listQuerySchema = z.object({
  harnessID: z.string().min(1),
  path: z.string().optional(),
})

const createBodySchema = z.object({
  harnessID: z.string().min(1),
  parent: z.string().min(1),
  path: z.string().min(1),
})

function requireDirectoryCapability(
  deps: ApiDependencies,
  harnessID: string,
  action: 'list' | 'create'
): void {
  const connection = deps.harness.connection(harnessID)
  const directories = connection?.capabilities.directories
  const supported =
    typeof directories === 'object' &&
    directories !== null &&
    !Array.isArray(directories) &&
    (directories as Record<string, unknown>)[action] === true
  if (supported) return
  const label = connection?.label ?? harnessID
  const verb = action === 'list' ? 'listing' : 'creation'
  throw new ApiRequestError(409, 'unsupported', `${label} does not support host directory ${verb}`)
}

export function registerDirectoryRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/directories',
    describeRoute({
      tags: ['directories'],
      operationId: 'listDirectories',
      summary: 'List host directories for a paired harness',
      responses: responses(
        jsonResponse(resolver(claraDirectoryListOutputSchema), 'Host directory entries')
      ),
    }),
    validator('query', listQuerySchema),
    async (c) => {
      const { harnessID: requestedHarnessID, path } = c.req.valid('query')
      const harnessID = requireHarnessContext(deps, requestedHarnessID)
      requireDirectoryCapability(deps, harnessID, 'list')
      const result = await forwardDtoTo(
        deps,
        harnessID,
        {
          method: 'GET',
          path: '/directories',
          search: query({ path }),
        },
        c.req.raw.signal,
        parseClaraDirectoryList
      )
      return c.json(result)
    }
  )

  app.post(
    '/v1/directories',
    describeRoute({
      tags: ['directories'],
      operationId: 'createDirectory',
      summary: 'Create a host directory for a paired harness',
      responses: responses(jsonResponse(resolver(claraDirectorySchema), 'Created directory')),
    }),
    validator('json', createBodySchema),
    async (c) => {
      const body = c.req.valid('json')
      const harnessID = requireHarnessContext(deps, body.harnessID)
      requireDirectoryCapability(deps, harnessID, 'create')
      const result = await forwardDtoTo(
        deps,
        harnessID,
        {
          method: 'POST',
          path: '/directories',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ parent: body.parent, path: body.path }),
        },
        c.req.raw.signal,
        parseClaraDirectory
      )
      return c.json(result)
    }
  )
}
