import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  claraCaseCreateBodySchema,
  claraCaseDetailSchema,
  claraCaseLogCreateBodySchema,
  claraCaseLogUpdateBodySchema,
  claraCaseThreadsBodySchema,
  claraCaseUpdateBodySchema,
  claraCaseViewSchema,
  claraCasesResponseSchema,
  type ClaraCaseDetail,
} from '@clara/api-contract'
import { CaseOperationError, HUMAN_OWNER_ACTOR, type CaseService } from '../../cases/service.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { optionalPositiveIntQuery } from '../query.ts'
import { emptyResponse, jsonResponse, responses, statusResponses } from '../schemas.ts'
import { invalidBodyHook, invalidQueryHook } from '../validation.ts'

type CaseRouteService = Pick<
  CaseService,
  | 'list'
  | 'create'
  | 'get'
  | 'update'
  | 'archive'
  | 'unarchive'
  | 'remove'
  | 'addThreads'
  | 'removeThread'
  | 'addLog'
  | 'updateLog'
  | 'deleteLog'
  | 'createAgentToken'
  | 'revokeAgentToken'
>

type CaseResolver = () => CaseRouteService | undefined

const caseParam = z.object({ caseID: z.string().min(1) })
const caseThreadParam = z.object({
  caseID: z.string().min(1),
  harnessID: z.string().min(1),
  threadID: z.string().min(1),
})
const caseLogParam = z.object({
  caseID: z.string().min(1),
  logID: z.string().min(1),
})

const listQuery = z.object({
  space: z.string().min(1).optional(),
  view: claraCaseViewSchema.optional(),
  harnessID: z.string().min(1).optional(),
  threadID: z.string().min(1).optional(),
  limit: optionalPositiveIntQuery,
})

const agentTokenCreateBody = z.object({
  harnessID: z.string().min(1),
  threadID: z.string().min(1),
  name: z.string().trim().min(1).max(100),
})

const agentTokenParam = z.object({ tokenID: z.string().min(1) })

export function registerCaseRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies,
  resolve: CaseResolver = () => deps.cases?.()
): void {
  function service(): CaseRouteService {
    const current = resolve()
    if (!current) {
      throw new ApiRequestError(
        503,
        'cases_unavailable',
        'Case management is not available on this hub.'
      )
    }
    return current
  }

  app.get(
    '/v1/cases',
    describeRoute({
      tags: ['cases'],
      operationId: 'listCases',
      summary: 'List Cases',
      responses: responses(jsonResponse(resolver(claraCasesResponseSchema), 'Cases')),
    }),
    validator('query', listQuery, invalidQueryHook),
    async (c) => {
      const { space, view, harnessID, threadID, limit } = c.req.valid('query')
      if (Boolean(harnessID) !== Boolean(threadID)) {
        throw new ApiRequestError(
          400,
          'invalid_query',
          'harnessID and threadID must be provided together.'
        )
      }
      const data = await mapCaseErrors(() =>
        service().list({
          ...(space ? { spaceID: space } : {}),
          ...(view ? { view } : {}),
          ...(harnessID && threadID ? { thread: { harnessID, threadID } } : {}),
          ...(limit === undefined ? {} : { limit }),
        })
      )
      return c.json({ data })
    }
  )

  app.post(
    '/v1/cases',
    describeRoute({
      tags: ['cases'],
      operationId: 'createCase',
      summary: 'Create a Case',
      responses: statusResponses(
        201,
        jsonResponse(resolver(claraCaseDetailSchema), 'Created Case')
      ),
    }),
    validator('json', claraCaseCreateBodySchema, invalidBodyHook),
    async (c) => {
      const input = c.req.valid('json')
      const detail = await mapCaseErrors(() => service().create(input, HUMAN_OWNER_ACTOR))
      return c.json(detail, 201)
    }
  )

  app.get(
    '/v1/cases/:caseID',
    describeRoute({
      tags: ['cases'],
      operationId: 'getCase',
      summary: 'Read one Case',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Case detail')),
    }),
    validator('param', caseParam),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const detail = await mapCaseErrors(() => service().get(caseID))
      return c.json(found(detail))
    }
  )

  app.patch(
    '/v1/cases/:caseID',
    describeRoute({
      tags: ['cases'],
      operationId: 'updateCase',
      summary: 'Update a Case name or description',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Updated Case')),
    }),
    validator('param', caseParam),
    validator('json', claraCaseUpdateBodySchema, invalidBodyHook),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const input = c.req.valid('json')
      const detail = await mapCaseErrors(() => service().update(caseID, input))
      return c.json(found(detail))
    }
  )

  app.post(
    '/v1/cases/:caseID/archive',
    describeRoute({
      tags: ['cases'],
      operationId: 'archiveCase',
      summary: 'Archive a Case',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Archived Case')),
    }),
    validator('param', caseParam),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const detail = await mapCaseErrors(() => service().archive(caseID))
      return c.json(found(detail))
    }
  )

  app.post(
    '/v1/cases/:caseID/unarchive',
    describeRoute({
      tags: ['cases'],
      operationId: 'unarchiveCase',
      summary: 'Unarchive a Case',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Unarchived Case')),
    }),
    validator('param', caseParam),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const detail = await mapCaseErrors(() => service().unarchive(caseID))
      return c.json(found(detail))
    }
  )

  app.delete(
    '/v1/cases/:caseID',
    describeRoute({
      tags: ['cases'],
      operationId: 'removeCase',
      summary: 'Delete a Case and its logs without touching threads',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', caseParam),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const removed = await mapCaseErrors(() => service().remove(caseID))
      if (!removed) {
        throw new ApiRequestError(404, 'case_not_found', 'That Case no longer exists.')
      }
      return c.body(null, 204)
    }
  )

  app.post(
    '/v1/cases/:caseID/threads',
    describeRoute({
      tags: ['cases'],
      operationId: 'addCaseThreads',
      summary: 'Link threads to a Case',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Updated Case')),
    }),
    validator('param', caseParam),
    validator('json', claraCaseThreadsBodySchema, invalidBodyHook),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const { threads } = c.req.valid('json')
      const detail = await mapCaseErrors(() => service().addThreads(caseID, threads))
      return c.json(found(detail))
    }
  )

  app.delete(
    '/v1/cases/:caseID/threads/:harnessID/:threadID',
    describeRoute({
      tags: ['cases'],
      operationId: 'removeCaseThread',
      summary: 'Remove an explicit thread link from a Case',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Updated Case')),
    }),
    validator('param', caseThreadParam),
    async (c) => {
      const { caseID, harnessID, threadID } = c.req.valid('param')
      const detail = await mapCaseErrors(() => service().removeThread(caseID, harnessID, threadID))
      return c.json(found(detail))
    }
  )

  app.post(
    '/v1/cases/:caseID/logs',
    describeRoute({
      tags: ['cases'],
      operationId: 'addCaseLog',
      summary: 'Add a log entry to a Case',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Updated Case')),
    }),
    validator('param', caseParam),
    validator('json', claraCaseLogCreateBodySchema, invalidBodyHook),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const input = c.req.valid('json')
      const detail = await mapCaseErrors(() => service().addLog(caseID, input, HUMAN_OWNER_ACTOR))
      return c.json(found(detail))
    }
  )

  app.patch(
    '/v1/cases/:caseID/logs/:logID',
    describeRoute({
      tags: ['cases'],
      operationId: 'updateCaseLog',
      summary: 'Edit a Case log entry',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Updated Case')),
    }),
    validator('param', caseLogParam),
    validator('json', claraCaseLogUpdateBodySchema, invalidBodyHook),
    async (c) => {
      const { caseID, logID } = c.req.valid('param')
      const input = c.req.valid('json')
      const detail = await mapCaseErrors(() => service().updateLog(caseID, logID, input))
      return c.json(found(detail))
    }
  )

  app.delete(
    '/v1/cases/:caseID/logs/:logID',
    describeRoute({
      tags: ['cases'],
      operationId: 'deleteCaseLog',
      summary: 'Delete a Case log entry',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Updated Case')),
    }),
    validator('param', caseLogParam),
    async (c) => {
      const { caseID, logID } = c.req.valid('param')
      const detail = await mapCaseErrors(() => service().deleteLog(caseID, logID))
      return c.json(found(detail))
    }
  )
  app.post(
    '/v1/cases/agent-tokens',
    describeRoute({
      tags: ['cases'],
      operationId: 'createCaseAgentToken',
      summary: 'Create a thread-scoped credential for agent Case logs',
      responses: statusResponses(
        201,
        jsonResponse(z.object({ id: z.string(), token: z.string() }), 'Created token')
      ),
    }),
    validator('json', agentTokenCreateBody, invalidBodyHook),
    async (c) => {
      const input = c.req.valid('json')
      const created = await mapCaseErrors(() =>
        service().createAgentToken(
          { harnessID: input.harnessID, threadID: input.threadID },
          input.name
        )
      )
      return c.json(created, 201)
    }
  )

  app.delete(
    '/v1/cases/agent-tokens/:tokenID',
    describeRoute({
      tags: ['cases'],
      operationId: 'revokeCaseAgentToken',
      summary: 'Revoke a thread-scoped agent Case credential',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', agentTokenParam),
    async (c) => {
      const { tokenID } = c.req.valid('param')
      if (!service().revokeAgentToken(tokenID)) {
        throw new ApiRequestError(404, 'agent_token_not_found', 'That token no longer exists.')
      }
      return c.body(null, 204)
    }
  )
}

function found(detail: ClaraCaseDetail | undefined): ClaraCaseDetail {
  if (!detail) throw new ApiRequestError(404, 'case_not_found', 'That Case no longer exists.')
  return detail
}

async function mapCaseErrors<T>(operation: () => T | Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (cause) {
    if (cause instanceof CaseOperationError) {
      throw new ApiRequestError(cause.status, cause.code, cause.message, cause.details)
    }
    throw cause
  }
}
