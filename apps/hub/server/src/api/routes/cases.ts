import type { Context, Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  claraCaseCreateBodySchema,
  claraCaseDetailSchema,
  claraCaseNotesBodySchema,
  claraCasePlanRefreshBodySchema,
  claraCasePlanRequestBodySchema,
  claraCaseRetryBodySchema,
  claraCaseStatusSchema,
  claraCasesResponseSchema,
  type ClaraCaseCreateBody,
  type ClaraCaseDetail,
  type ClaraCaseSummary,
} from '@clara/api-contract'
import { CaseOperationError, type CaseListOptions, type CaseRemoval } from '../../cases/service.ts'
import { getCaseService } from '../../cases/registry.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { resolveThreadTarget } from '../harness-scope.ts'
import { optionalPositiveIntQuery } from '../query.ts'
import { emptyResponse, jsonResponse, responses, statusResponses } from '../schemas.ts'

/** The Case operations the API needs; the runtime CaseService satisfies this. */
export type CaseRouteService = {
  list: (options?: CaseListOptions) => ClaraCaseSummary[]
  create: (input: ClaraCaseCreateBody) => ClaraCaseDetail
  get: (caseID: string) => ClaraCaseDetail | undefined
  updateNotes: (caseID: string, notes: string) => ClaraCaseDetail | undefined
  refreshPlans: (caseID: string, threadID?: string) => Promise<ClaraCaseDetail | undefined>
  requestPlanUpdate: (
    caseID: string,
    threadID: string,
    instruction?: string
  ) => Promise<ClaraCaseDetail | undefined>
  close: (caseID: string) => Promise<ClaraCaseDetail | undefined>
  reopen: (caseID: string) => Promise<ClaraCaseDetail | undefined>
  retryStep: (caseID: string, step: string) => Promise<ClaraCaseDetail | undefined>
  remove: (caseID: string) => Promise<CaseRemoval>
}

type CaseResolver = () => CaseRouteService | undefined

const caseParam = z.object({ caseID: z.string().min(1) })

const listQuery = z.object({
  space: z.string().min(1).optional(),
  status: claraCaseStatusSchema.optional(),
  limit: optionalPositiveIntQuery,
})

export function registerCaseRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies,
  resolve: CaseResolver = deps.cases ?? getCaseService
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
    validator('query', listQuery),
    async (c) => {
      const { space, status, limit } = c.req.valid('query')
      const data = await mapCaseErrors(() =>
        service().list({
          ...(space ? { spaceID: space } : {}),
          ...(status ? { status } : {}),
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
      summary: 'Create a manual draft Case',
      responses: statusResponses(
        201,
        jsonResponse(resolver(claraCaseDetailSchema), 'Created Case')
      ),
    }),
    validator('json', claraCaseCreateBodySchema),
    async (c) => {
      const input = c.req.valid('json')
      const detail = await mapCaseErrors(() => service().create(input))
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
    '/v1/cases/:caseID/notes',
    describeRoute({
      tags: ['cases'],
      operationId: 'updateCaseNotes',
      summary: 'Update the owner notes on a Case',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Updated Case')),
    }),
    validator('param', caseParam),
    validator('json', claraCaseNotesBodySchema),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const { notes } = c.req.valid('json')
      const detail = await mapCaseErrors(() => service().updateNotes(caseID, notes))
      return c.json(found(detail))
    }
  )

  app.post(
    '/v1/cases/:caseID/plans/refresh',
    describeRoute({
      tags: ['cases'],
      operationId: 'refreshCasePlans',
      summary: 'Refresh the stored plan of a Case or one linked thread',
      requestBody: {
        required: false,
        content: {
          'application/json': { schema: resolver(claraCasePlanRefreshBodySchema) },
        },
      },
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Refreshed Case')),
    }),
    validator('param', caseParam),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const { threadID } = await readOptionalBody(c, claraCasePlanRefreshBodySchema)
      const harnessThreadID = threadID
        ? resolveThreadTarget(deps, threadID).harnessThreadID
        : undefined
      const detail = await mapCaseErrors(() => service().refreshPlans(caseID, harnessThreadID))
      return c.json(found(detail))
    }
  )

  app.post(
    '/v1/cases/:caseID/plans/request',
    describeRoute({
      tags: ['cases'],
      operationId: 'requestCasePlanUpdate',
      summary: 'Ask a linked thread to update its plan',
      responses: responses(
        jsonResponse(resolver(claraCaseDetailSchema), 'Requests the plan update')
      ),
    }),
    validator('param', caseParam),
    validator('json', claraCasePlanRequestBodySchema),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const { threadID, instruction } = c.req.valid('json')
      const target = resolveThreadTarget(deps, threadID)
      const detail = await mapCaseErrors(() =>
        service().requestPlanUpdate(caseID, target.harnessThreadID, instruction)
      )
      return c.json(found(detail))
    }
  )

  app.post(
    '/v1/cases/:caseID/close',
    describeRoute({
      tags: ['cases'],
      operationId: 'closeCase',
      summary: 'Close a Case and archive its linked threads',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Closed Case')),
    }),
    validator('param', caseParam),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const detail = await mapCaseErrors(() => service().close(caseID))
      return c.json(found(detail))
    }
  )

  app.post(
    '/v1/cases/:caseID/reopen',
    describeRoute({
      tags: ['cases'],
      operationId: 'reopenCase',
      summary: 'Reopen a Case and unarchive its linked threads',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Reopened Case')),
    }),
    validator('param', caseParam),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const detail = await mapCaseErrors(() => service().reopen(caseID))
      return c.json(found(detail))
    }
  )

  app.post(
    '/v1/cases/:caseID/retry',
    describeRoute({
      tags: ['cases'],
      operationId: 'retryCaseStep',
      summary: 'Retry a failed Case lifecycle or summary step',
      responses: responses(jsonResponse(resolver(claraCaseDetailSchema), 'Retried Case step')),
    }),
    validator('param', caseParam),
    validator('json', claraCaseRetryBodySchema),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const { step } = c.req.valid('json')
      if (step === 'delete' || step.startsWith('delete:')) {
        throw new ApiRequestError(
          400,
          'invalid_step',
          `Delete steps cannot be retried; use DELETE /v1/cases/${caseID} instead.`
        )
      }
      const detail = await mapCaseErrors(() => service().retryStep(caseID, step))
      return c.json(found(detail))
    }
  )

  app.delete(
    '/v1/cases/:caseID',
    describeRoute({
      tags: ['cases'],
      operationId: 'removeCase',
      summary: 'Delete a Case and every linked thread',
      responses: statusResponses(204, emptyResponse()),
    }),
    validator('param', caseParam),
    async (c) => {
      const { caseID } = c.req.valid('param')
      const result = await mapCaseErrors(() => service().remove(caseID))
      if (result.removed) return c.body(null, 204)
      if (result.code === 'case_not_found' || result.code === undefined) {
        throw new ApiRequestError(
          404,
          'case_not_found',
          result.error ?? 'That Case no longer exists.'
        )
      }
      const status = result.code === 'case_busy' ? 409 : 502
      throw new ApiRequestError(
        status,
        result.code,
        result.error ?? 'The Case could not be deleted.',
        result.detail
      )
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

async function readOptionalBody<T>(
  c: Context<{ Variables: ApiVariables }>,
  schema: z.ZodType<T>
): Promise<T> {
  const text = await c.req.text()
  let value: unknown = {}
  if (text.trim()) {
    try {
      value = JSON.parse(text)
    } catch {
      throw new ApiRequestError(400, 'invalid_json', 'The request body is not valid JSON.')
    }
  }
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new ApiRequestError(
      400,
      'invalid_body',
      'The request body is invalid.',
      parsed.error.issues
    )
  }
  return parsed.data
}
