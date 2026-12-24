import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  claraHarnessMutationResponseSchema,
  claraHarnessOfflineAlertsRequestSchema,
  claraHarnessRunnerActionSchema,
  claraHarnessRunnerDetailsSchema,
  claraHarnessRunnerStatusSchema,
  claraHarnessRunnerWorkspaceRequestSchema,
  claraHarnessTestResultSchema,
  claraHarnessUpdateResultSchema,
  claraRunnerLogsResponseSchema,
} from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses } from '../schemas.ts'
import { invalidBodyHook, invalidQueryHook } from '../validation.ts'

const HARNESS_TAG = 'harness'
const runnerLogsQuerySchema = z.object({
  tail: z.coerce.number().int().min(1).max(500).optional(),
})

export function registerHarnessControlRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  function control() {
    const current = deps.harnessControl?.()
    if (!current) {
      throw new ApiRequestError(503, 'controls_unavailable', 'Hub controls are not available')
    }
    return current
  }

  app.post(
    '/v1/harnesses/:id/test',
    describeRoute({
      tags: [HARNESS_TAG],
      operationId: 'testHarness',
      summary: 'Probe one paired harness through its adapter',
      responses: responses(jsonResponse(resolver(claraHarnessTestResultSchema), 'Harness test')),
    }),
    async (c) => {
      const id = harnessId(c.req.param('id'))
      return c.json(await control().testHarness(id))
    }
  )

  app.post(
    '/v1/harnesses/:id/update',
    describeRoute({
      tags: [HARNESS_TAG],
      operationId: 'updateHarnessAdapter',
      summary: 'Ask a paired adapter to update itself from the registry',
      responses: responses(
        jsonResponse(resolver(claraHarnessUpdateResultSchema), 'Adapter update accepted')
      ),
    }),
    async (c) => {
      const id = harnessId(c.req.param('id'))
      return c.json(await control().updateHarness(id))
    }
  )

  app.get(
    '/v1/harnesses/:id/runner',
    describeRoute({
      tags: [HARNESS_TAG],
      operationId: 'getHarnessRunner',
      summary: 'Read the device runner on the machine that runs one adapter',
      responses: responses(
        jsonResponse(resolver(claraHarnessRunnerStatusSchema), 'Device runner status')
      ),
    }),
    async (c) => {
      const id = harnessId(c.req.param('id'))
      return c.json(await control().harnessRunner(id))
    }
  )

  app.get(
    '/v1/harnesses/:id/runner/details',
    describeRoute({
      tags: [HARNESS_TAG],
      operationId: 'getHarnessRunnerDetails',
      summary: 'Read the full device runner report through one adapter',
      responses: responses(
        jsonResponse(resolver(claraHarnessRunnerDetailsSchema), 'Device runner details')
      ),
    }),
    async (c) => {
      const id = harnessId(c.req.param('id'))
      return c.json(await control().harnessRunnerDetails(id))
    }
  )

  app.get(
    '/v1/harnesses/:id/runner/logs',
    describeRoute({
      tags: [HARNESS_TAG],
      operationId: 'getHarnessRunnerLogs',
      summary: 'Read the tail of the device runner log through one adapter',
      responses: responses(
        jsonResponse(resolver(claraRunnerLogsResponseSchema), 'Runner log tail')
      ),
    }),
    validator('query', runnerLogsQuerySchema, invalidQueryHook),
    async (c) => {
      const id = harnessId(c.req.param('id'))
      return c.json(await control().harnessRunnerLogs(id, c.req.valid('query').tail))
    }
  )

  app.post(
    '/v1/harnesses/:id/runner/workspaces/stop',
    describeRoute({
      tags: [HARNESS_TAG],
      operationId: 'stopHarnessRunnerWorkspace',
      summary: 'Stop serving one workspace on the machine that runs one adapter',
      responses: responses(
        jsonResponse(resolver(claraHarnessRunnerDetailsSchema), 'Device runner details')
      ),
    }),
    validator('json', claraHarnessRunnerWorkspaceRequestSchema, invalidBodyHook),
    async (c) => {
      const id = harnessId(c.req.param('id'))
      const { workspace } = c.req.valid('json')
      return c.json(await control().stopHarnessRunnerWorkspace(id, workspace))
    }
  )

  app.post(
    '/v1/harnesses/:id/runner/:action',
    describeRoute({
      tags: [HARNESS_TAG],
      operationId: 'controlHarnessRunner',
      summary: 'Start or stop the device runner request of one adapter',
      responses: responses(
        jsonResponse(resolver(claraHarnessRunnerStatusSchema), 'Device runner status')
      ),
    }),
    async (c) => {
      const id = harnessId(c.req.param('id'))
      const action = claraHarnessRunnerActionSchema.safeParse(c.req.param('action'))
      if (!action.success) {
        throw new ApiRequestError(400, 'bad_request', 'The runner action must be start or stop')
      }
      return c.json(await control().harnessRunnerAction(id, action.data))
    }
  )

  app.post(
    '/v1/harnesses/:id/offline-alerts',
    describeRoute({
      tags: [HARNESS_TAG],
      operationId: 'setHarnessOfflineAlerts',
      summary: 'Set whether an offline adapter raises an alert',
      responses: responses(
        jsonResponse(resolver(claraHarnessMutationResponseSchema), 'Harness updated')
      ),
    }),
    validator('json', claraHarnessOfflineAlertsRequestSchema, invalidBodyHook),
    async (c) => {
      const id = harnessId(c.req.param('id'))
      return c.json(await control().setHarnessOfflineAlerts(id, c.req.valid('json').enabled))
    }
  )

  app.post(
    '/v1/harnesses/:id/forget',
    describeRoute({
      tags: [HARNESS_TAG],
      operationId: 'forgetHarness',
      summary: 'Forget a paired harness while keeping the record for deletion',
      responses: responses(
        jsonResponse(resolver(claraHarnessMutationResponseSchema), 'Harness forgotten')
      ),
    }),
    async (c) => {
      const id = harnessId(c.req.param('id'))
      return c.json(await control().forgetHarness(id))
    }
  )

  app.delete(
    '/v1/harnesses/:id',
    describeRoute({
      tags: [HARNESS_TAG],
      operationId: 'deleteHarness',
      summary: 'Permanently delete a forgotten harness record',
      responses: responses(
        jsonResponse(resolver(claraHarnessMutationResponseSchema), 'Harness deleted')
      ),
    }),
    async (c) => {
      const id = harnessId(c.req.param('id'))
      return c.json(await control().deleteHarness(id))
    }
  )
}

function harnessId(value: string | undefined): string {
  if (!value || value.length > 128 || value.includes('/') || value.includes('\0')) {
    throw new ApiRequestError(400, 'bad_request', 'Invalid harness id')
  }
  return value
}
