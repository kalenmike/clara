import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import { claraHistoryThreadsResponseSchema } from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { emptyResponse, jsonResponse, responses, statusResponses } from '../schemas.ts'

function historyService(deps: ApiDependencies) {
  const history = deps.history?.()
  if (!history) {
    throw new ApiRequestError(
      503,
      'history_unavailable',
      'Retained thread history is not available on this hub.'
    )
  }
  return history
}

export function registerHistoryRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/history/threads',
    describeRoute({
      tags: ['history'],
      operationId: 'listHistoryThreads',
      summary: 'List threads captured in the hub transcript log',
      description:
        'Reads hub metadata and log manifests only. Listings stay available while an ' +
        'adapter is offline and never call or fall back to a harness.',
      responses: responses(
        jsonResponse(resolver(claraHistoryThreadsResponseSchema), 'Captured history threads')
      ),
    }),
    validator(
      'query',
      z.object({
        status: z.enum(['pending', 'ready', 'incomplete']).optional(),
        space: z.string().min(1).optional(),
        project: z.string().min(1).optional(),
        harnessID: z.string().min(1).optional(),
      })
    ),
    async (c) => {
      const params = c.req.valid('query')
      const history = deps.history?.()
      const data = history
        ? history.listCapturedThreads({
            ...(params.status ? { status: params.status } : {}),
            ...(params.space ? { spaceID: params.space } : {}),
            ...(params.project ? { projectID: params.project } : {}),
            ...(params.harnessID ? { harnessID: params.harnessID } : {}),
          })
        : []
      return c.json({ data })
    }
  )

  app.post(
    '/v1/history/threads/:threadID/capture',
    describeRoute({
      tags: ['history'],
      operationId: 'captureHistoryThread',
      summary: 'Capture one thread into the hub transcript log',
      description:
        'Requests an immediate adapter snapshot for one Clara thread and waits for ' +
        'the capture attempt to finish. The call is idempotent: unknown threads, ' +
        'disabled history, deleted logs, and offline adapters complete without error.',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', z.object({ threadID: z.string().min(1) })),
    async (c) => {
      await historyService(deps).captureThread(c.req.valid('param').threadID)
      return c.body(null, 204)
    }
  )

  app.delete(
    '/v1/history/threads/:threadID',
    describeRoute({
      tags: ['history'],
      operationId: 'clearHistoryThread',
      summary: 'Clear saved history for one thread without deleting the thread',
      description:
        'Removes the retained transcript log and capture metadata using the ' +
        'crash-tolerant tombstone path. The live Clara thread is untouched.',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', z.object({ threadID: z.string().min(1) })),
    async (c) => {
      await historyService(deps).clearThread(c.req.valid('param').threadID)
      return c.body(null, 204)
    }
  )

  app.delete(
    '/v1/history',
    describeRoute({
      tags: ['history'],
      operationId: 'clearHistory',
      summary: 'Clear all saved hub history without deleting live Clara threads',
      description:
        'Removes every retained transcript log and capture metadata row using ' +
        'the crash-tolerant tombstone path. Live Clara threads stay intact.',
      responses: responses(
        jsonResponse(
          resolver(z.object({ cleared: z.number().int().nonnegative() })),
          'Cleared history summary'
        )
      ),
    }),
    async (c) => c.json({ cleared: await historyService(deps).clearAll() })
  )
}
