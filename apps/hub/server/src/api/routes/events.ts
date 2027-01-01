import type { ClaraEvent } from '@clara/api-contract'
import { describeRoute, validator } from 'hono-openapi'
import type { Hono } from 'hono'
import { z } from 'zod'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { createEventStream, createThreadIdMapper } from '../event-stream.ts'
import { requireHarnessContext } from '../harness-scope.ts'
import { errorResponse } from '../schemas.ts'
import { isHarnessThreadDeletionPending } from '../../threads/pending-deletion.ts'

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
      summary:
        'Stream harness events as server-sent events; omit harnessID for hub-wide public events',
      responses: {
        200: {
          description: 'Harness or hub-wide event stream',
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
      if (!harnessID && !deps.canAccess()) {
        throw new ApiRequestError(403, 'disabled', 'Harness access is disabled by an admin setting')
      }
      const harness = harnessID ? requireHarnessContext(deps, harnessID) : undefined
      const hub = deps.events?.()
      if (!hub) {
        throw new ApiRequestError(
          503,
          'events_unavailable',
          'The hub event stream is not running right now'
        )
      }

      let unsubscribe: () => void = () => undefined
      let unsubscribePublic: () => void = () => undefined
      let removeAbortListener: () => void = () => undefined
      const stream = createEventStream({
        onClose: () => {
          unsubscribe()
          unsubscribePublic()
          removeAbortListener()
        },
      })

      if (harness) {
        unsubscribe = hub.subscribe((frame) => {
          if (frame.harnessID !== harness) return
          if (isPendingThreadEvent(deps, harness, frame.event)) return
          const mapped = mapThreadIds(harness, frame.event)
          if (mapped) stream.send(mapped)
        })
      }
      unsubscribePublic = hub.subscribePublic((event) => {
        stream.send(event)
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

function isPendingThreadEvent(
  deps: ApiDependencies,
  harnessID: string,
  event: ClaraEvent
): boolean {
  const data = 'data' in event ? event.data : undefined
  if (!data || typeof data !== 'object') return false
  const record = data as {
    threadID?: unknown
    form?: { threadID?: unknown }
    item?: { threadID?: unknown }
  }
  const threadID =
    typeof record.threadID === 'string'
      ? record.threadID
      : typeof record.form?.threadID === 'string'
        ? record.form.threadID
        : typeof record.item?.threadID === 'string'
          ? record.item.threadID
          : undefined
  return Boolean(
    threadID && isHarnessThreadDeletionPending(deps.harness.metadata, harnessID, threadID)
  )
}
