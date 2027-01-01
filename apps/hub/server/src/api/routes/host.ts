import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  claraHostAdapterActionResponseSchema,
  claraHostAdapterActionSchema,
  claraInterfaceMutationRequestSchema,
  claraInterfaceMutationResponseSchema,
  claraInterfacesResponseSchema,
  claraRunnerActionRequestSchema,
  claraRunnerLogsResponseSchema,
  claraRunnerReportSchema,
  claraServiceLogsResponseSchema,
  claraServicesResponseSchema,
} from '@clara/api-contract'
import {
  isHostActionFailure,
  isHostAdapterKind,
  type HostActionService,
} from '../../host/actions.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses } from '../schemas.ts'

const HOST_TAG = 'host'
const serviceNameSchema = z.enum(['hub', 'panel', 'engine', 'web', 'lab'])
const optionalServiceNameSchema = z.enum(['engine', 'lab', 'panel', 'web'])
const serviceActionSchema = z.enum(['start', 'stop', 'restart'])
const interfaceKindSchema = z.enum(['desktop', 'tui'])
const interfaceActionSchema = z.enum(['install', 'upgrade', 'uninstall'])
const runnerActionSchema = z.enum(['start', 'stop', 'restart'])
const tailQuerySchema = z.object({
  tail: z.coerce.number().int().min(1).max(500).optional(),
})
const workspaceQuerySchema = z.object({ workspace: z.string().min(1).max(4_096).optional() })

export function registerHostRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  function host(): HostActionService {
    const current = deps.hostActions?.()
    if (!current) {
      throw new ApiRequestError(
        503,
        'host_actions_unavailable',
        'Host service controls are unavailable on this hub'
      )
    }
    return current
  }

  app.get(
    '/v1/services',
    describeRoute({
      tags: [HOST_TAG],
      operationId: 'listServices',
      summary: 'Read hub and optional service status',
      responses: responses(jsonResponse(resolver(claraServicesResponseSchema), 'Service status')),
    }),
    async (c) => c.json(await mapHost(() => host().services()))
  )

  app.get(
    '/v1/services/:name/logs',
    describeRoute({
      tags: [HOST_TAG],
      operationId: 'getServiceLogs',
      summary: 'Read the tail of one service log',
      responses: responses(
        jsonResponse(resolver(claraServiceLogsResponseSchema), 'Service log tail')
      ),
    }),
    validator('param', z.object({ name: serviceNameSchema })),
    validator('query', tailQuerySchema),
    (c) => {
      const { name } = c.req.valid('param')
      const { tail } = c.req.valid('query')
      return mapHostSync(() => c.json(host().serviceLogs(name, tail)))
    }
  )

  app.post(
    '/v1/services/:name/:action',
    describeRoute({
      tags: [HOST_TAG],
      operationId: 'controlService',
      summary: 'Start, stop, or restart one optional hub service',
      responses: responses(jsonResponse(resolver(claraServicesResponseSchema), 'Service status')),
    }),
    validator('param', z.object({ name: optionalServiceNameSchema, action: serviceActionSchema })),
    async (c) => {
      const { name, action } = c.req.valid('param')
      return c.json(await mapHost(() => host().serviceAction(name, action)))
    }
  )

  app.get(
    '/v1/interfaces',
    describeRoute({
      tags: [HOST_TAG],
      operationId: 'listInterfaces',
      summary: 'Read installed desktop and terminal interface status',
      responses: responses(
        jsonResponse(resolver(claraInterfacesResponseSchema), 'Interface status')
      ),
    }),
    (c) => c.json(host().interfaces())
  )

  app.post(
    '/v1/interfaces/:kind/:action',
    describeRoute({
      tags: [HOST_TAG],
      operationId: 'manageInterface',
      summary: 'Install, upgrade, or uninstall one interface on the hub host',
      responses: responses(
        jsonResponse(resolver(claraInterfaceMutationResponseSchema), 'Interface status')
      ),
    }),
    validator('param', z.object({ kind: interfaceKindSchema, action: interfaceActionSchema })),
    async (c) => {
      const { kind, action } = c.req.valid('param')
      const body = await c.req.json().catch(() => ({}))
      const parsed = claraInterfaceMutationRequestSchema.safeParse(body)
      if (!parsed.success) {
        throw new ApiRequestError(400, 'invalid_body', 'The interface request is invalid')
      }
      return c.json(await mapHost(() => host().interfaceAction(kind, action, parsed.data)))
    }
  )

  app.get(
    '/v1/runners',
    describeRoute({
      tags: [HOST_TAG],
      operationId: 'getRunners',
      summary: 'Read hub runner status and engine registrations',
      responses: responses(jsonResponse(resolver(claraRunnerReportSchema), 'Runner status')),
    }),
    validator('query', workspaceQuerySchema),
    async (c) => c.json(await mapHost(() => host().runner(c.req.valid('query').workspace)))
  )

  app.get(
    '/v1/runners/logs',
    describeRoute({
      tags: [HOST_TAG],
      operationId: 'getRunnerLogs',
      summary: 'Read the tail of the device runner log',
      responses: responses(
        jsonResponse(resolver(claraRunnerLogsResponseSchema), 'Runner log tail')
      ),
    }),
    validator('query', tailQuerySchema),
    (c) => {
      const { tail } = c.req.valid('query')
      return mapHostSync(() => c.json(host().runnerLogs(tail)))
    }
  )

  app.post(
    '/v1/runners/:action',
    describeRoute({
      tags: [HOST_TAG],
      operationId: 'controlRunner',
      summary: 'Start, stop, or restart the hub runner',
      responses: responses(jsonResponse(resolver(claraRunnerReportSchema), 'Runner status')),
    }),
    validator('param', z.object({ action: runnerActionSchema })),
    async (c) => {
      const { action } = c.req.valid('param')
      const parsed = claraRunnerActionRequestSchema.safeParse(await c.req.json().catch(() => ({})))
      if (!parsed.success)
        throw new ApiRequestError(400, 'invalid_body', 'The request body is invalid')
      return c.json(await mapHost(() => host().runnerAction(action, parsed.data.workspace)))
    }
  )

  app.post(
    '/v1/adapters/:kind/:action',
    describeRoute({
      tags: [HOST_TAG],
      operationId: 'controlHostAdapter',
      summary: 'Start or stop one adapter on the hub host',
      responses: responses(
        jsonResponse(resolver(claraHostAdapterActionResponseSchema), 'Host adapter action result')
      ),
    }),
    async (c) => {
      const kind = c.req.param('kind')
      if (!isHostAdapterKind(kind)) {
        throw new ApiRequestError(400, 'invalid_kind', 'The adapter kind is invalid')
      }
      const action = claraHostAdapterActionSchema.safeParse(c.req.param('action'))
      if (!action.success) {
        throw new ApiRequestError(400, 'bad_request', 'The adapter action must be start or stop')
      }
      const lifecycle = deps.hostActions?.()?.adapterLifecycle
      if (lifecycle) {
        lifecycle.request(kind, action.data)
        return c.json({ ok: true as const })
      }
      return c.json(await mapHost(() => host().adapterAction(kind, action.data)))
    }
  )
}

async function mapHost<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (cause) {
    throw mapHostFailure(cause)
  }
}

function mapHostSync<T>(operation: () => T): T {
  try {
    return operation()
  } catch (cause) {
    throw mapHostFailure(cause)
  }
}

function mapHostFailure(cause: unknown): unknown {
  if (isHostActionFailure(cause)) {
    return new ApiRequestError(cause.status, cause.code, cause.message)
  }
  return cause
}
