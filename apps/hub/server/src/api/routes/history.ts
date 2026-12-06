import { existsSync, readFileSync } from 'node:fs'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { createGunzip, createGzip } from 'node:zlib'
import { describeRoute, resolver, validator } from 'hono-openapi'
import type { Hono } from 'hono'
import { z } from 'zod'
import {
  claraThreadMessagesResponseSchema,
  claraThreadSchema,
  claraThreadsResponseSchema,
} from '@clara/api-contract'
import { toHistoryThread } from '../../history/dto.ts'
import { HistoryExportBusyError, HistoryExportEmptyError } from '../../history/export.ts'
import type { HistoryService } from '../../history/service.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { optionalBooleanQuery, optionalPositiveIntQuery } from '../query.ts'
import {
  emptyResponse,
  errorResponse,
  jsonResponse,
  responses,
  statusResponses,
} from '../schemas.ts'

const historyThreadParam = z.object({ threadID: z.string().min(1) })
const exportParam = z.object({ exportID: z.string().min(1) })
const exportThreadParam = z.object({
  exportID: z.string().min(1),
  threadID: z.string().min(1),
})
const exportBody = z
  .object({
    scope: z
      .object({
        spaceID: z.string().min(1).optional(),
        projectID: z.string().min(1).optional(),
        harnessID: z.string().min(1).optional(),
      })
      .optional(),
    clear: z.boolean().optional(),
  })
  .passthrough()

function service(deps: ApiDependencies): HistoryService {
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
      operationId: 'listRetainedThreads',
      summary: 'List threads with a retained transcript or tombstone',
      responses: responses(jsonResponse(resolver(claraThreadsResponseSchema), 'Retained threads')),
    }),
    validator(
      'query',
      z.object({
        space: z.string().min(1).optional(),
        project: z.string().min(1).optional(),
        harnessID: z.string().min(1).optional(),
        status: z.enum(['live', 'partial', 'complete']).optional(),
        exported: optionalBooleanQuery,
        limit: optionalPositiveIntQuery,
      })
    ),
    (c) => {
      const params = c.req.valid('query')
      const data = service(deps)
        .list({
          ...(params.space ? { spaceID: params.space } : {}),
          ...(params.project ? { projectID: params.project } : {}),
          ...(params.harnessID ? { harnessID: params.harnessID } : {}),
          ...(params.status ? { status: params.status } : {}),
          ...(params.exported === undefined ? {} : { exported: params.exported }),
          ...(params.limit === undefined ? {} : { limit: params.limit }),
        })
        .map(toHistoryThread)
      return c.json({ data, cursor: { previous: null, next: null } })
    }
  )

  app.get(
    '/v1/history/threads/:threadID',
    describeRoute({
      tags: ['history'],
      operationId: 'getRetainedThread',
      summary: 'Read one retained thread',
      responses: responses(jsonResponse(resolver(claraThreadSchema), 'Retained thread')),
    }),
    validator('param', historyThreadParam),
    (c) => {
      const record = service(deps).thread(c.req.valid('param').threadID)
      if (!record) {
        throw new ApiRequestError(404, 'history_not_found', 'No retained history for that thread.')
      }
      return c.json(toHistoryThread(record))
    }
  )

  app.get(
    '/v1/history/threads/:threadID/messages',
    describeRoute({
      tags: ['history'],
      operationId: 'listRetainedMessages',
      summary: 'List retained messages for a thread',
      responses: responses(
        jsonResponse(resolver(claraThreadMessagesResponseSchema), 'Retained messages')
      ),
    }),
    validator('param', historyThreadParam),
    validator(
      'query',
      z.object({
        order: z.enum(['asc', 'desc']).optional(),
        limit: optionalPositiveIntQuery,
        cursor: z.string().optional(),
      })
    ),
    async (c) => {
      const history = service(deps)
      const { threadID } = c.req.valid('param')
      const record = history.thread(threadID)
      if (!record) {
        throw new ApiRequestError(404, 'history_not_found', 'No retained history for that thread.')
      }
      if (record.messageCount === 0 && record.lastExportID) {
        const data = await history.exportThreadMessages(record.lastExportID, threadID)
        if (!data) {
          throw new ApiRequestError(
            410,
            'history_export_missing',
            'That saved transcript export is no longer available.'
          )
        }
        return c.json({
          data,
          cursor: { previous: null, next: null },
          source: 'export',
          capturedAt: record.capturedAt,
          truncated: record.truncated,
          ...(record.exportedAt !== undefined ? { exportedAt: record.exportedAt } : {}),
          exportID: record.lastExportID,
        })
      }
      const params = c.req.valid('query')
      const page = history.messages(threadID, {
        ...(params.order ? { order: params.order } : {}),
        ...(params.limit === undefined ? {} : { limit: params.limit }),
        ...(params.cursor ? { cursor: params.cursor } : {}),
      })
      return c.json({
        ...page,
        source: 'history',
        capturedAt: record.capturedAt,
        truncated: record.truncated,
        ...(record.exportedAt !== undefined ? { exportedAt: record.exportedAt } : {}),
        ...(record.lastExportID ? { exportID: record.lastExportID } : {}),
      })
    }
  )

  app.delete(
    '/v1/history/threads/:threadID',
    describeRoute({
      tags: ['history'],
      operationId: 'deleteRetainedThread',
      summary: 'Delete a retained thread and its transcript',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', historyThreadParam),
    (c) => {
      service(deps).deleteThread(c.req.valid('param').threadID)
      return c.body(null, 204)
    }
  )

  app.post(
    '/v1/history/export',
    describeRoute({
      tags: ['history'],
      operationId: 'exportRetainedHistory',
      summary: 'Export retained history and optionally clear the message rows',
      responses: {
        202: { description: 'The export started' },
        400: errorResponse,
        401: errorResponse,
        403: errorResponse,
        409: errorResponse,
        503: errorResponse,
      },
    }),
    validator('json', exportBody),
    (c) => {
      const history = service(deps)
      if (!history.exportAvailable()) {
        throw new ApiRequestError(
          503,
          'history_export_unavailable',
          'History export is not available on this hub.'
        )
      }
      const body = c.req.valid('json')
      try {
        const record = history.startExport({
          ...(body.scope ? { scope: body.scope } : {}),
          clear: body.clear !== false,
        })
        return c.json({ export: record }, 202)
      } catch (cause) {
        if (cause instanceof HistoryExportBusyError) {
          throw new ApiRequestError(409, cause.code, cause.message)
        }
        if (cause instanceof HistoryExportEmptyError) {
          throw new ApiRequestError(409, cause.code, cause.message)
        }
        throw cause
      }
    }
  )

  app.get(
    '/v1/history/exports',
    describeRoute({
      tags: ['history'],
      operationId: 'listHistoryExports',
      summary: 'List retained-history exports',
      responses: responses(jsonResponse(z.object({ data: z.array(z.unknown()) }), 'Exports')),
    }),
    (c) => c.json({ data: service(deps).listExports() })
  )

  app.get(
    '/v1/history/exports/:exportID',
    describeRoute({
      tags: ['history'],
      operationId: 'getHistoryExport',
      summary: 'Read one retained-history export',
      responses: responses(jsonResponse(z.record(z.string(), z.unknown()), 'Export')),
    }),
    validator('param', exportParam),
    (c) => {
      const record = service(deps).exportRecord(c.req.valid('param').exportID)
      if (!record) {
        throw new ApiRequestError(404, 'history_export_not_found', 'That export does not exist.')
      }
      return c.json(record)
    }
  )

  app.get(
    '/v1/history/exports/:exportID/threads/:threadID',
    describeRoute({
      tags: ['history'],
      operationId: 'downloadHistoryThread',
      summary: 'Download one exported thread as NDJSON gzip',
      // `statusResponses` supplies the 400 slot that hono-openapi otherwise
      // clones from the shared error response, which contains a resolver.
      responses: statusResponses(200, { description: 'NDJSON gzip bytes' }),
    }),
    validator('param', exportThreadParam),
    (c) => {
      const { exportID, threadID } = c.req.valid('param')
      const path = service(deps).exportThreadFile(exportID, threadID)
      if (!path) {
        throw new ApiRequestError(404, 'history_export_not_found', 'That exported thread is gone.')
      }
      return new Response(readFileSync(path), {
        headers: {
          'content-type': 'application/gzip',
          'content-disposition': `attachment; filename="clara-thread-${threadID}.jsonl.gz"`,
        },
      })
    }
  )

  app.get(
    '/v1/history/exports/:exportID/download',
    describeRoute({
      tags: ['history'],
      operationId: 'downloadHistoryExport',
      summary: 'Download every exported thread as one NDJSON gzip',
      // See `downloadHistoryThread`: a validation error response must exist so
      // hono-openapi does not clone the shared resolver-bearing error object.
      responses: statusResponses(200, { description: 'NDJSON gzip bytes' }),
    }),
    validator('param', exportParam),
    (c) => {
      const { exportID } = c.req.valid('param')
      const record = service(deps).exportRecord(exportID)
      if (!record) {
        throw new ApiRequestError(404, 'history_export_not_found', 'That export does not exist.')
      }
      const entries = service(deps).listExportThreads(exportID)
      const body = Readable.toWeb(
        Readable.from(combinedLines(entries)).pipe(createGzip({ level: 9 }))
      ) as ReadableStream
      return new Response(body, {
        headers: {
          'content-type': 'application/gzip',
          'content-disposition': `attachment; filename="clara-history-${exportID}.ndjson.gz"`,
        },
      })
    }
  )
}

async function* combinedLines(entries: Array<{ path: string }>): AsyncGenerator<Buffer | string> {
  for (const entry of entries) {
    if (!existsSync(entry.path)) continue
    const input = createReadStream(entry.path).pipe(createGunzip())
    for await (const chunk of input) yield chunk as Buffer
  }
}
