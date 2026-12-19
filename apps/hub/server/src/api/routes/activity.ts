import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  claraActivityThreadsResponseSchema,
  claraRunningToolsResponseSchema,
} from '@clara/api-contract'
import { RunningActivityService } from '../../activity/running.ts'
import { ActivityThreadsService } from '../../activity/threads.ts'
import type { ThreadSignalsService } from '../../activity/thread-signals.ts'
import type { ApiDependencies, ApiVariables } from '../context.ts'
import { optionalBooleanQuery } from '../query.ts'
import { jsonResponse, responses } from '../schemas.ts'

export function registerActivityRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies,
  signals: ThreadSignalsService,
  running: () => RunningActivityService
): void {
  const service = new ActivityThreadsService(deps, signals)

  app.get(
    '/v1/activity/threads',
    describeRoute({
      tags: ['activity'],
      operationId: 'listActivityThreads',
      summary: 'List Inbox and Outbox threads across paired harnesses',
      responses: responses(
        jsonResponse(
          resolver(claraActivityThreadsResponseSchema),
          'Activity threads and harness status'
        )
      ),
    }),
    validator(
      'query',
      z.object({ refresh: optionalBooleanQuery, space: z.string().min(1).optional() })
    ),
    async (c) => {
      const { refresh, space } = c.req.valid('query')
      return c.json(
        await service.load(c.req.raw.signal, {
          refresh: refresh === true,
          ...(space ? { spaceID: space } : {}),
        })
      )
    }
  )

  app.get(
    '/v1/activity/running-tools',
    describeRoute({
      tags: ['activity'],
      operationId: 'listRunningTools',
      summary: 'List in-flight tool calls and commands across paired harnesses',
      responses: responses(
        jsonResponse(
          resolver(claraRunningToolsResponseSchema),
          'Running tools, their threads, and harness status'
        )
      ),
    }),
    validator(
      'query',
      z.object({
        refresh: optionalBooleanQuery,
        spaces: z.string().optional(),
      })
    ),
    async (c) => {
      const { refresh, spaces } = c.req.valid('query')
      const spaceIDs = [
        ...new Set(
          (spaces ?? '')
            .split(',')
            .map((spaceID) => spaceID.trim())
            .filter(Boolean)
        ),
      ]
      return c.json(
        await running().load(
          {
            refresh: refresh === true,
            ...(spaceIDs.length > 0 ? { spaceIDs } : {}),
          },
          c.req.raw.signal
        )
      )
    }
  )

  app.get(
    '/v1/activity/running',
    describeRoute({
      tags: ['activity'],
      operationId: 'listRunningThreads',
      summary: 'List running threads across paired harnesses',
      deprecated: true,
      responses: responses(
        jsonResponse(
          resolver(claraActivityThreadsResponseSchema),
          'Running threads and harness status'
        )
      ),
    }),
    validator(
      'query',
      z.object({ refresh: optionalBooleanQuery, space: z.string().min(1).optional() })
    ),
    async (c) => {
      const { refresh, space } = c.req.valid('query')
      return c.json(
        await service.load(c.req.raw.signal, {
          refresh: refresh === true,
          runningOnly: true,
          ...(space ? { spaceID: space } : {}),
        })
      )
    }
  )
}
