import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import { claraArtifactListOutputSchema, claraArtifactReadOutputSchema } from '@clara/api-contract'
import type { ApiDependencies, ApiVariables } from '../context.ts'
import { forwardDtoTo, parseClaraArtifactList, parseClaraArtifactRead } from '../dto.ts'
import { resolveThreadTarget } from '../harness-scope.ts'
import { optionalBooleanQuery } from '../query.ts'
import { jsonResponse, responses } from '../schemas.ts'

const threadParam = z.object({ threadID: z.string().min(1) })

export function registerThreadArtifactRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/threads/:threadID/artifacts',
    describeRoute({
      tags: ['threads'],
      operationId: 'listThreadArtifacts',
      summary: 'List files a thread made or changed outside its project',
      responses: responses(
        jsonResponse(resolver(claraArtifactListOutputSchema), 'Artifacts, newest first')
      ),
    }),
    validator('param', threadParam),
    async (c) => {
      const target = resolveThreadTarget(deps, c.req.valid('param').threadID)
      const result = await forwardDtoTo(
        deps,
        target.harnessID,
        {
          method: 'GET',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/artifacts`,
        },
        c.req.raw.signal,
        parseClaraArtifactList
      )
      return c.json(result)
    }
  )

  app.get(
    '/v1/threads/:threadID/artifacts/:artifactID',
    describeRoute({
      tags: ['threads'],
      operationId: 'readThreadArtifact',
      summary: 'Read one of a thread’s artifacts',
      description:
        'Text returns a capped UTF-8 preview and other files return base64. Pass ' +
        '`raw=true` for the exact bytes. A file over 5 MiB returns no content.',
      responses: responses(
        jsonResponse(resolver(claraArtifactReadOutputSchema), 'Artifact contents')
      ),
    }),
    validator('param', threadParam.extend({ artifactID: z.string().regex(/^[\w-]+$/) })),
    validator('query', z.object({ raw: optionalBooleanQuery })),
    async (c) => {
      const { threadID, artifactID } = c.req.valid('param')
      const { raw } = c.req.valid('query')
      const target = resolveThreadTarget(deps, threadID)
      const result = await forwardDtoTo(
        deps,
        target.harnessID,
        {
          method: 'GET',
          path: `/threads/${encodeURIComponent(target.harnessThreadID)}/artifacts/${artifactID}`,
          ...(raw ? { search: '?raw=true' } : {}),
        },
        c.req.raw.signal,
        parseClaraArtifactRead
      )
      return c.json(result)
    }
  )
}
