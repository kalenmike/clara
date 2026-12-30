import {
  claraUsageReminderCancelOutputSchema,
  claraUsageReminderCreateSchema,
  claraUsageReminderListOutputSchema,
  claraUsageReminderOutputSchema,
} from '@clara/api-contract'
import { describeRoute, resolver, validator } from 'hono-openapi'
import type { Hono } from 'hono'
import { z } from 'zod'
import { UsageReminderError } from '../../usage/reminders.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { requireHarness } from '../harness-scope.ts'
import { jsonResponse, responses } from '../schemas.ts'

const listQuery = z.object({ harnessID: z.string().min(1) })
const reminderID = z.object({ id: z.string().min(1) })

export function registerUsageReminderRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/usage/reminders',
    describeRoute({
      tags: ['catalog'],
      operationId: 'listUsageReminders',
      summary: 'List open remind-me notifications for exhausted plan limits',
      responses: responses(
        jsonResponse(resolver(claraUsageReminderListOutputSchema), 'Open usage reminders')
      ),
    }),
    validator('query', listQuery),
    async (c) => {
      const { harnessID } = c.req.valid('query')
      requireHarness(deps, harnessID)
      const service = reminders(deps)
      return c.json({ reminders: service.list(harnessID) })
    }
  )

  app.put(
    '/v1/usage/reminders',
    describeRoute({
      tags: ['catalog'],
      operationId: 'createUsageReminder',
      summary: 'Ask the hub to notify when an exhausted limit becomes usable',
      responses: responses(
        jsonResponse(resolver(claraUsageReminderOutputSchema), 'Open usage reminder')
      ),
    }),
    validator('json', claraUsageReminderCreateSchema),
    async (c) => {
      const input = c.req.valid('json')
      requireHarness(deps, input.harnessID)
      try {
        const reminder = await reminders(deps).create(input)
        return c.json({ reminder })
      } catch (cause) {
        if (cause instanceof UsageReminderError) {
          throw new ApiRequestError(cause.status, cause.code, cause.message)
        }
        throw cause
      }
    }
  )

  app.delete(
    '/v1/usage/reminders/:id',
    describeRoute({
      tags: ['catalog'],
      operationId: 'cancelUsageReminder',
      summary: 'Cancel an open usage reminder',
      responses: responses(
        jsonResponse(resolver(claraUsageReminderCancelOutputSchema), 'Reminder cancelled')
      ),
    }),
    validator('param', reminderID),
    async (c) => {
      const { id } = c.req.valid('param')
      if (!reminders(deps).cancel(id)) {
        throw new ApiRequestError(404, 'reminder_missing', 'That usage reminder no longer exists')
      }
      return c.json({ ok: true as const })
    }
  )
}

function reminders(deps: ApiDependencies) {
  const service = deps.usageReminders?.()
  if (!service) {
    throw new ApiRequestError(
      503,
      'usage_reminders_unavailable',
      'Push notifications are not configured for this hub'
    )
  }
  return service
}
