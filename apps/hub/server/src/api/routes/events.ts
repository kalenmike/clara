import { describeRoute, validator } from 'hono-openapi'
import type { Hono } from 'hono'
import { z } from 'zod'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { createEventStream, createThreadIdMapper } from '../event-stream.ts'
import { requireHarnessContext } from '../harness-scope.ts'
import { errorResponse } from '../schemas.ts'

export function registerEventRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  // One mapper per app keeps public IDs cached across reconnects. It only
  // reads/records identities; it never changes the shared harness frames.
  const mapThreadIds = createThreadIdMapper(deps.harness.metadata)

  app.get(
    '/v1/events',
    describeRoute({
      tags: ['events'],
      operationId: 'subscribeEvents',
      summary: 'Stream harness events as server-sent events',
      responses: {
        200: {
          description: 'Harness event stream',
          content: {
            'text/event-stream': {
              schema: { type: 'string' },
            },
          },
        },
        400: errorResponse,
        401: errorResponse,
        403: errorResponse,
        502: errorResponse,
        503: errorResponse,
      },
    }),
    validator('query', z.object({ harnessID: z.string().min(1).optional() })),
    (c) => {
      const { harnessID } = c.req.valid('query')
      const harness = requireHarnessContext(deps, harnessID)
      const hub = deps.events?.()
      if (!hub) {
        throw new ApiRequestError(
          503,
          'events_unavailable',
          'The hub event stream is not running right now'
        )
      }

      let unsubscribe: () => void = () => undefined
      let removeAbortListener: () => void = () => undefined
      const stream = createEventStream({
        onClose: () => {
          unsubscribe()
          removeAbortListener()
        },
      })

      unsubscribe = hub.subscribe((frame) => {
        if (frame.harnessID !== harness) return
        stream.send(mapThreadIds(harness, frame.event))
      })

      const signal = c.req.raw.signal
      const abort = (): void => stream.close()
      if (signal.aborted) abort()
      else {
        signal.addEventListener('abort', abort, { once: true })
        removeAbortListener = () => signal.removeEventListener('abort', abort)
      }

      return stream.response
    }
  )
}
