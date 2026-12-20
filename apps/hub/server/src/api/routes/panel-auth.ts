import type { Context, Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import {
  CLARA_PANEL_SESSION_HEADER,
  claraPanelAuthStatusSchema,
  claraPanelLoginRequestSchema,
  claraPanelLoginResultSchema,
  claraPanelLogoutResultSchema,
  claraPanelPasswordChangeRequestSchema,
  claraPanelSetupRequestSchema,
  type ClaraPanelAuthStatus,
  type ClaraPanelLoginResult,
  type ClaraPanelLogoutResult,
} from '@clara/api-contract'
import { PanelAuth, PanelAuthError } from '../../panel/auth.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { errorResponse, jsonResponse, responses } from '../schemas.ts'

const AUTH_TAG = 'panel-auth'
const API_SOURCE = 'api'

const loginRequestSchema = claraPanelLoginRequestSchema
  .strict()
  .meta({ id: 'ClaraPanelLoginRequest' })
const setupRequestSchema = claraPanelSetupRequestSchema
  .strict()
  .meta({ id: 'ClaraPanelSetupRequest' })
const passwordChangeRequestSchema = claraPanelPasswordChangeRequestSchema
  .strict()
  .meta({ id: 'ClaraPanelPasswordChangeRequest' })

const authResponses = {
  ...responses(jsonResponse(resolver(claraPanelLoginResultSchema), 'Signed-in panel session')),
  429: errorResponse,
}

const statusResponses = {
  ...responses(jsonResponse(resolver(claraPanelAuthStatusSchema), 'Panel authentication status')),
  429: errorResponse,
}

const logoutResponses = {
  ...responses(jsonResponse(resolver(claraPanelLogoutResultSchema), 'Signed out')),
  429: errorResponse,
}

type AuthContext = Context<{ Variables: ApiVariables }>

/** Keep validation failures in the API error shape the panel already reads. */
function invalidBodyMessage(result: {
  success: false
  error: readonly { message?: string; path?: readonly unknown[] }[]
}): string {
  const issue = result.error[0]
  const field = issue?.path
    ?.map((segment) => {
      if (typeof segment === 'string' || typeof segment === 'number') return String(segment)
      if (segment && typeof segment === 'object' && 'key' in segment) {
        return String((segment as { key: unknown }).key)
      }
      return undefined
    })
    .filter((segment): segment is string => Boolean(segment))
    .join('.')
  return field
    ? `Invalid or unknown field: ${field}`
    : (issue?.message ?? 'The request body is invalid')
}

function requireAuth(deps: ApiDependencies): PanelAuth {
  const auth = deps.panelAuth?.()
  if (!auth) {
    throw new ApiRequestError(503, 'auth_unavailable', 'Panel authentication is unavailable')
  }
  return auth
}

function sessionToken(c: AuthContext): string | undefined {
  const value = c.req.header(CLARA_PANEL_SESSION_HEADER)?.trim()
  return value || undefined
}

function loginResult(result: {
  user: ClaraPanelLoginResult['user']
  token: string
  maxAgeSeconds: number
  remember: boolean
}): ClaraPanelLoginResult {
  return {
    user: result.user,
    token: result.token,
    maxAgeSeconds: result.maxAgeSeconds,
    remember: result.remember,
  }
}

function authFailure(c: AuthContext, deps: ApiDependencies, cause: unknown): Response {
  if (cause instanceof PanelAuthError) {
    const headers = cause.retryAfter ? { 'retry-after': String(cause.retryAfter) } : undefined
    return c.json(
      { error: { code: cause.code, message: cause.message } },
      cause.status as 400 | 401 | 409 | 429 | 500,
      headers
    )
  }
  deps.log('panel auth request failed', cause)
  return c.json(
    { error: { code: 'auth_failed', message: 'Could not complete the sign-in request' } },
    500
  )
}

export function registerPanelAuthRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/panel-auth/status',
    describeRoute({
      tags: [AUTH_TAG],
      operationId: 'getPanelAuthStatus',
      summary: 'Read panel authentication and owner setup status',
      responses: statusResponses,
    }),
    (c) => {
      const auth = requireAuth(deps)
      const status: ClaraPanelAuthStatus = auth.status(sessionToken(c))
      return c.json(status)
    }
  )

  app.post(
    '/v1/panel-auth/login',
    describeRoute({
      tags: [AUTH_TAG],
      operationId: 'loginPanelAuth',
      summary: 'Sign in to the hub panel',
      responses: authResponses,
    }),
    validator('json', loginRequestSchema, (result, c) => {
      if (!result.success) {
        return c.json(
          { error: { code: 'invalid_body', message: invalidBodyMessage(result) } },
          400 as const
        )
      }
    }),
    async (c) => {
      const auth = requireAuth(deps)
      const input = c.req.valid('json')
      try {
        const result = await auth.login(
          input.username,
          input.password,
          API_SOURCE,
          input.remember === true
        )
        return c.json(loginResult(result))
      } catch (cause) {
        return authFailure(c, deps, cause)
      }
    }
  )

  app.post(
    '/v1/panel-auth/setup',
    describeRoute({
      tags: [AUTH_TAG],
      operationId: 'setupPanelAuth',
      summary: 'Create the first owner account or complete a host reset',
      responses: authResponses,
    }),
    validator('json', setupRequestSchema, (result, c) => {
      if (!result.success) {
        return c.json(
          { error: { code: 'invalid_body', message: invalidBodyMessage(result) } },
          400 as const
        )
      }
    }),
    async (c) => {
      const auth = requireAuth(deps)
      const input = c.req.valid('json')
      try {
        const result = await auth.setup(
          input.token,
          input.username,
          input.password,
          API_SOURCE,
          input.remember === true
        )
        try {
          await deps.onPanelSetupComplete?.()
        } catch (cause) {
          deps.log('the hub did not start after owner setup', cause)
        }
        return c.json(loginResult(result))
      } catch (cause) {
        return authFailure(c, deps, cause)
      }
    }
  )

  app.post(
    '/v1/panel-auth/password',
    describeRoute({
      tags: [AUTH_TAG],
      operationId: 'changePanelPassword',
      summary: 'Change the signed-in owner password and replace the session',
      responses: authResponses,
    }),
    validator('json', passwordChangeRequestSchema, (result, c) => {
      if (!result.success) {
        return c.json(
          { error: { code: 'invalid_body', message: invalidBodyMessage(result) } },
          400 as const
        )
      }
    }),
    async (c) => {
      const auth = requireAuth(deps)
      const token = sessionToken(c)
      const user = auth.userForToken(token)
      if (!user) {
        throw new ApiRequestError(401, 'unauthorized', 'Sign in to the hub panel')
      }
      const input = c.req.valid('json')
      try {
        const result = await auth.changePassword(
          user.id,
          input.currentPassword,
          input.newPassword,
          auth.isRemembered(token)
        )
        return c.json(loginResult(result))
      } catch (cause) {
        return authFailure(c, deps, cause)
      }
    }
  )

  app.delete(
    '/v1/panel-auth/login',
    describeRoute({
      tags: [AUTH_TAG],
      operationId: 'logoutPanelAuth',
      summary: 'Sign out of the hub panel and revoke the session',
      responses: logoutResponses,
    }),
    (c) => {
      const auth = requireAuth(deps)
      const token = sessionToken(c)
      const user = auth.userForToken(token)
      if (!user) {
        throw new ApiRequestError(401, 'unauthorized', 'Sign in to the hub panel')
      }
      auth.logout(token)
      const result: ClaraPanelLogoutResult = { ok: true }
      return c.json(result)
    }
  )
}
