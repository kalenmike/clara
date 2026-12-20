import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import {
  claraOrchestrationResponseSchema,
  claraOrchestrationUpdateSchema,
} from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses } from '../schemas.ts'
import { invalidBodyHook } from '../validation.ts'

export function registerOrchestrationRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  function control() {
    const current = deps.orchestration?.()
    if (!current) {
      throw new ApiRequestError(503, 'controls_unavailable', 'Hub controls are not available')
    }
    return current
  }

  app.get(
    '/v1/orchestration',
    describeRoute({
      tags: ['orchestration'],
      operationId: 'getOrchestration',
      summary: 'Read local orchestration service state',
      responses: responses(
        jsonResponse(resolver(claraOrchestrationResponseSchema), 'Orchestration state')
      ),
    }),
    (c) => c.json({ orchestration: control().read() })
  )

  app.put(
    '/v1/orchestration',
    describeRoute({
      tags: ['orchestration'],
      operationId: 'updateOrchestration',
      summary: 'Start or stop the local orchestration service',
      responses: responses(
        jsonResponse(resolver(claraOrchestrationResponseSchema), 'Orchestration state')
      ),
    }),
    validator('json', claraOrchestrationUpdateSchema, invalidBodyHook),
    async (c) => {
      const orchestration = await control().update(c.req.valid('json').enabled)
      return c.json({ orchestration })
    }
  )
}
