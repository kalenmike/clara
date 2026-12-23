import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import {
  claraHarnessMutationResponseSchema,
  claraHarnessOfflineAlertsRequestSchema,
  claraHarnessRunnerActionSchema,
  claraHarnessRunnerStatusSchema,
  claraHarnessTestResultSchema,
  claraHarnessUpdateResultSchema,
} from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses } from '../schemas.ts'
import { invalidBodyHook } from '../validation.ts'

const HARNESS_TAG = 'harness'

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
