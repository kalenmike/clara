import type { Hono } from 'hono'
import { describeRoute, resolver } from 'hono-openapi'
import { claraHubLogsSchema, claraHubStatusSchema } from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses } from '../schemas.ts'

const HUB_TAG = 'hub'

export function registerHubRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/status',
    describeRoute({
      tags: [HUB_TAG],
      operationId: 'getHubStatus',
      summary: 'Read the hub status snapshot',
      description:
        'Returns hub, harness, transport, device, push, controls, storage, and traffic status. ' +
        'Secrets and error details are redacted.',
      responses: responses(jsonResponse(resolver(claraHubStatusSchema), 'Hub status')),
    }),
    async (c) => {
      const source = deps.hubStatus?.()
      if (!source) {
        throw new ApiRequestError(503, 'status_unavailable', 'Hub status is unavailable')
      }
      return c.json(await source.status())
    }
  )

  app.get(
    '/v1/logs',
    describeRoute({
      tags: [HUB_TAG],
      operationId: 'getHubLogs',
      summary: 'Read the hub activity log',
      description:
        'Returns the hub service activity log with secrets redacted. Harness events stream on /v1/events.',
      responses: responses(jsonResponse(resolver(claraHubLogsSchema), 'Hub logs')),
    }),
    async (c) => {
      const source = deps.hubStatus?.()
      if (!source) {
        throw new ApiRequestError(503, 'logs_unavailable', 'Hub logs are unavailable')
      }
      return c.json(await source.logs())
    }
  )
}
