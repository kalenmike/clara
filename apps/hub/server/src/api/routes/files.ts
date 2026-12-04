import { describeRoute, resolver, validator } from 'hono-openapi'
import type { Hono } from 'hono'
import { z } from 'zod'
import { claraFileListOutputSchema, claraFileReadOutputSchema } from '@clara/api-contract'
import type { ApiDependencies, ApiVariables } from '../context.ts'
import { forwardDtoTo, parseClaraFileList, parseClaraFileRead } from '../dto.ts'
import { locationQuery } from '../harness.ts'
import { resolveHarnessForDirectory } from '../harness-scope.ts'
import { jsonResponse, responses } from '../schemas.ts'

const locationQuerySchema = z.object({
  directory: z.string().min(1).optional(),
  harnessID: z.string().min(1).optional(),
})

export function registerFileRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/files/list',
    describeRoute({
      tags: ['files'],
      operationId: 'listFiles',
      summary: 'List one directory in a workspace',
      responses: responses(jsonResponse(resolver(claraFileListOutputSchema), 'Directory entries')),
    }),
    validator(
      'query',
      locationQuerySchema.extend({
        path: z.string().optional(),
      })
    ),
    async (c) => {
      const { directory, harnessID, path } = c.req.valid('query')
      const result = await forwardDtoTo(
        deps,
        resolveHarnessForDirectory(deps, directory, harnessID),
        {
          method: 'GET',
          path: '/files/list',
          search: locationQuery(directory, { path }),
        },
        c.req.raw.signal,
        parseClaraFileList
      )
      return c.json(result)
    }
  )

  app.get(
    '/v1/files/read',
    describeRoute({
      tags: ['files'],
      operationId: 'readFile',
      summary: 'Read a text file in a workspace',
      responses: responses(jsonResponse(resolver(claraFileReadOutputSchema), 'File contents')),
    }),
    validator(
      'query',
      locationQuerySchema.extend({
        path: z.string().min(1),
      })
    ),
    async (c) => {
      const { directory, harnessID, path } = c.req.valid('query')
      const result = await forwardDtoTo(
        deps,
        resolveHarnessForDirectory(deps, directory, harnessID),
        {
          method: 'GET',
          path: '/files/read',
          search: locationQuery(directory, { path }),
        },
        c.req.raw.signal,
        parseClaraFileRead
      )
      return c.json(result)
    }
  )
}
