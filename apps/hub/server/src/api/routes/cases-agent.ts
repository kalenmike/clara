import type { Context, Hono } from 'hono'
import { z } from 'zod'
import {
  claraCaseLogCreateBodySchema,
  claraCaseLogUpdateBodySchema,
  type ClaraCaseDetail,
} from '@clara/api-contract'
import { CaseOperationError, type CaseService } from '../../cases/service.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { invalidBodyMessage, type ValidationIssue } from '../validation.ts'

const caseParam = z.object({ caseID: z.string().min(1) })
const logParam = z.object({ caseID: z.string().min(1), logID: z.string().min(1) })

/**
 * Narrow, thread-scoped API used only by the agent Case tool. Credentials are
 * minted by the owner API and grant access only to open Cases containing the
 * token's thread.
 */
export function registerAgentCaseRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  function service(): CaseService {
    const current = deps.cases?.()
    if (!current) {
      throw new ApiRequestError(503, 'cases_unavailable', 'Case management is not available.')
    }
    return current
  }

  function principal(c: Context) {
    const header = c.req.header('authorization') ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
    const resolved = token ? service().authenticateAgent(token) : undefined
    if (!resolved) {
      throw new ApiRequestError(401, 'unauthorized', 'A valid Case agent token is required')
    }
    return resolved
  }

  app.get('/agent/v1/cases', async (c) => {
    const data = await mapCaseErrors(() => service().agentCases(principal(c)))
    return c.json({ data })
  })

  app.get('/agent/v1/cases/:caseID', async (c) => {
    const params = caseParam.safeParse(c.req.param())
    if (!params.success) throw new ApiRequestError(400, 'invalid_param', 'A Case ID is required.')
    const detail = await mapCaseErrors(() => service().agentCase(params.data.caseID, principal(c)))
    return c.json(found(detail))
  })

  app.post('/agent/v1/cases/:caseID/logs', async (c) => {
    const params = caseParam.safeParse(c.req.param())
    const body = claraCaseLogCreateBodySchema.safeParse(await readBody(c))
    if (!params.success) throw new ApiRequestError(400, 'invalid_param', 'A Case ID is required.')
    if (!body.success) throw invalidBody(body)
    const detail = await mapCaseErrors(() =>
      service().agentAddLog(params.data.caseID, body.data, principal(c))
    )
    return c.json(found(detail))
  })

  app.patch('/agent/v1/cases/:caseID/logs/:logID', async (c) => {
    const params = logParam.safeParse(c.req.param())
    const body = claraCaseLogUpdateBodySchema.safeParse(await readBody(c))
    if (!params.success) {
      throw new ApiRequestError(400, 'invalid_param', 'A Case and log ID are required.')
    }
    if (!body.success) throw invalidBody(body)
    const detail = await mapCaseErrors(() =>
      service().agentUpdateLog(params.data.caseID, params.data.logID, body.data, principal(c))
    )
    return c.json(found(detail))
  })
}

async function readBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    return undefined
  }
}

function invalidBody(result: { error: { issues: readonly ValidationIssue[] } }) {
  return new ApiRequestError(
    400,
    'invalid_body',
    invalidBodyMessage({ error: result.error.issues })
  )
}

function found(detail: ClaraCaseDetail | undefined): ClaraCaseDetail {
  if (!detail) throw new ApiRequestError(404, 'case_not_found', 'That Case is not available.')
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
