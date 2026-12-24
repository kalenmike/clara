import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import { claraThreadNotesSchema, claraThreadNotesUpdateSchema } from '@clara/api-contract'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { errorResponse, jsonResponse, responses } from '../schemas.ts'

const threadNotesParam = z.object({ threadID: z.string().min(1) })

export function registerThreadNotesRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  function store() {
    const current = deps.threadNotes?.()
    if (!current) {
      throw new ApiRequestError(
        503,
        'thread_notes_unavailable',
        'Thread notes are not available on this hub.'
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

  app.get(
    '/v1/threads/:threadID/notes',
    describeRoute({
      tags: ['threads'],
      operationId: 'getThreadNotes',
      summary: 'Read the scratch pad note for a thread',
      responses: responses(jsonResponse(resolver(claraThreadNotesSchema), 'Thread notes')),
    }),
    validator('param', threadNotesParam),
    (c) => {
      const { threadID } = c.req.valid('param')
      requireKnownThread(threadID)
      return c.json(store().read(threadID))
    }
  )

  app.put(
    '/v1/threads/:threadID/notes',
    describeRoute({
      tags: ['threads'],
      operationId: 'updateThreadNotes',
      summary: 'Save the scratch pad note for a thread',
      responses: {
        ...responses(jsonResponse(resolver(claraThreadNotesSchema), 'Saved thread notes')),
        409: errorResponse,
      },
    }),
    validator('param', threadNotesParam),
    validator('json', claraThreadNotesUpdateSchema),
    (c) => {
      const { threadID } = c.req.valid('param')
      const body = c.req.valid('json')
      requireKnownThread(threadID)
      const result = store().write(threadID, body)
      if (!result.ok) {
        throw new ApiRequestError(
          409,
          'thread_notes_conflict',
          'Thread notes changed on another device.',
          result.note
        )
      }
      return c.json(result.note)
    }
  )
}
