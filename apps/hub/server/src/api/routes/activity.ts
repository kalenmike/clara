import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  claraActivityThreadsResponseSchema,
  claraRunningToolsResponseSchema,
  claraThreadWaitingOutputSchema,
} from '@clara/api-contract'
import { RunningActivityService } from '../../activity/running.ts'
import { ActivityThreadsService } from '../../activity/threads.ts'
import type { ApiDependencies, ApiVariables } from '../context.ts'
import { optionalBooleanQuery } from '../query.ts'
import { jsonResponse, responses } from '../schemas.ts'

export function registerActivityRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies,
  running: () => RunningActivityService
): void {
  const service = new ActivityThreadsService(deps)

  app.get(
    '/v1/activity/threads',
    describeRoute({
      tags: ['activity'],
      operationId: 'listActivityThreads',
      summary: 'List Attention and Working threads across paired harnesses',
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
    '/v1/threads/waiting',
    describeRoute({
      tags: ['threads'],
      operationId: 'listWaitingThreads',
      summary: 'List threads waiting on background work',
      responses: responses(
        jsonResponse(
          resolver(claraThreadWaitingOutputSchema),
          'Threads that still own running background work'
        )
      ),
    }),
    validator('query', z.object({ refresh: optionalBooleanQuery })),
    async (c) => {
      const { refresh } = c.req.valid('query')
      return c.json(await running().waiting({ refresh: refresh === true }, c.req.raw.signal))
    }
  )

  app.get(
    '/v1/activity/running-tools',
    describeRoute({
      tags: ['activity'],
      operationId: 'listRunningTools',
      summary: 'List running tool calls, commands, and threads across paired harnesses',
      responses: responses(
        jsonResponse(
          resolver(claraRunningToolsResponseSchema),
          'Running tools, their threads, active running threads, and harness status'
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
