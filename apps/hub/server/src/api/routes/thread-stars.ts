import { randomUUID } from 'node:crypto'
import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import { claraThreadStarsSchema } from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses } from '../schemas.ts'

const threadParam = z.object({ threadID: z.string().min(1) })
const starParam = threadParam.extend({ messageID: z.string().min(1).max(512) })

export function registerThreadStarsRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  function store() {
    const current = deps.threadStars?.()
    if (!current) {
      throw new ApiRequestError(
        503,
        'thread_stars_unavailable',
        'Message stars are not available on this hub.'
      )
    }
    return current
  }

  function requireKnownThread(threadID: string): void {
    if (deps.harness.metadata.threadInfoForPublicId(threadID)) return
    if (deps.history?.()?.getCapturedThread(threadID)) return
    throw new ApiRequestError(404, 'thread_unknown', 'That thread is not known to this hub.', {
      threadID,
    })
  }

  /** No harness knows about stars, so the hub tells every other device to refresh. */
  function publish(threadID: string): void {
    const target = deps.harness.metadata.threadForPublicId(threadID)
    if (!target) return
    deps.events?.()?.publish({
      harnessID: target.harnessID,
      event: {
        id: `evt_${randomUUID()}`,
        created: Date.now(),
        type: 'thread.stars.updated',
        data: { threadID: target.threadID },
      },
    })
  }

  app.get(
    '/v1/threads/:threadID/stars',
    describeRoute({
      tags: ['threads'],
      operationId: 'getThreadStars',
      summary: 'List the starred messages in a thread',
      responses: responses(jsonResponse(resolver(claraThreadStarsSchema), 'Starred messages')),
    }),
    validator('param', threadParam),
    (c) => {
      const { threadID } = c.req.valid('param')
      requireKnownThread(threadID)
      return c.json(store().list(threadID))
    }
  )

  app.put(
    '/v1/threads/:threadID/stars/:messageID',
    describeRoute({
      tags: ['threads'],
      operationId: 'starThreadMessage',
      summary: 'Star a message',
      responses: responses(jsonResponse(resolver(claraThreadStarsSchema), 'Starred messages')),
    }),
    validator('param', starParam),
    (c) => {
      const { threadID, messageID } = c.req.valid('param')
      requireKnownThread(threadID)
      const stars = store().add(threadID, messageID)
      publish(threadID)
      return c.json(stars)
    }
  )

  app.delete(
    '/v1/threads/:threadID/stars/:messageID',
    describeRoute({
      tags: ['threads'],
      operationId: 'unstarThreadMessage',
      summary: 'Remove the star from a message',
      responses: responses(jsonResponse(resolver(claraThreadStarsSchema), 'Starred messages')),
    }),
    validator('param', starParam),
    (c) => {
      const { threadID, messageID } = c.req.valid('param')
      requireKnownThread(threadID)
      const stars = store().remove(threadID, messageID)
      publish(threadID)
      return c.json(stars)
    }
  )
}
