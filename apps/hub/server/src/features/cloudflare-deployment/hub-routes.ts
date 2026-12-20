import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import {
  claraHubCloudflareAccountsRequestSchema,
  claraHubCloudflareAccountsResponseSchema,
  claraHubCloudflareDeployRequestSchema,
  claraHubCloudflareDeployResponseSchema,
  claraHubCloudflareForgetResponseSchema,
  claraHubCloudflareZonesRequestSchema,
  claraHubCloudflareZonesResponseSchema,
} from '@clara/api-contract'
import { ApiRequestError, type ApiVariables } from '../../api/context.ts'
import { controlBodyLimit } from '../../api/body-limit.ts'
import { jsonResponse, responses } from '../../api/schemas.ts'
import { invalidBodyHook } from '../../api/validation.ts'
import { CloudflareError } from './cloudflare-client.ts'
import { RelayDeploymentError, validateCustomHostname } from './deploy.ts'
import type { CloudflareDeploymentState } from './state.ts'

const CLOUDFLARE_TAG = 'cloudflare'
const STATE_ERRORS = new Set(['deploy_in_progress', 'env_managed', 'token_required'])

export function registerCloudflareRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  state: CloudflareDeploymentState
): void {
  app.post(
    '/v1/relay/cloudflare/accounts',
    describeRoute({
      tags: [CLOUDFLARE_TAG],
      operationId: 'listCloudflareAccounts',
      summary: 'List Cloudflare accounts available to a Workers-scoped token',
      responses: responses(
        jsonResponse(resolver(claraHubCloudflareAccountsResponseSchema), 'Cloudflare accounts')
      ),
    }),
    controlBodyLimit,
    validator('json', claraHubCloudflareAccountsRequestSchema, invalidBodyHook),
    async (c) => {
      const { token } = c.req.valid('json')
      try {
        const accounts = await state.listAccounts(token !== undefined ? { token } : {})
        return c.json({ accounts })
      } catch (cause) {
        if (isStateError(cause, 'token_required')) throw tokenRequired()
        cloudflareFailure(cause, state)
      }
    }
  )

  app.post(
    '/v1/relay/cloudflare/zones',
    describeRoute({
      tags: [CLOUDFLARE_TAG],
      operationId: 'listCloudflareZones',
      summary: 'List zones available to the Cloudflare token for one account',
      responses: responses(
        jsonResponse(resolver(claraHubCloudflareZonesResponseSchema), 'Cloudflare zones')
      ),
    }),
    controlBodyLimit,
    validator('json', claraHubCloudflareZonesRequestSchema, invalidBodyHook),
    async (c) => {
      const input = c.req.valid('json')
      try {
        const zones = await state.listZones(input)
        return c.json({ zones })
      } catch (cause) {
        if (isStateError(cause, 'token_required')) throw tokenRequired()
        cloudflareFailure(cause, state)
      }
    }
  )

  app.post(
    '/v1/relay/cloudflare/deploy',
    describeRoute({
      tags: [CLOUDFLARE_TAG],
      operationId: 'deployCloudflareRelay',
      summary: 'Deploy the relay Worker and connect the hub to it',
      responses: responses(
        jsonResponse(
          resolver(claraHubCloudflareDeployResponseSchema),
          'Cloudflare relay deployment'
        )
      ),
    }),
    controlBodyLimit,
    validator('json', claraHubCloudflareDeployRequestSchema, invalidBodyHook),
    async (c) => {
      const input = c.req.valid('json')
      let customDomain: { hostname: string; zoneId?: string } | undefined
      if (input.customDomain) {
        try {
          customDomain = {
            hostname: validateCustomHostname(input.customDomain.hostname),
            ...(input.customDomain.zoneId ? { zoneId: input.customDomain.zoneId } : {}),
          }
        } catch (cause) {
          if (cause instanceof RelayDeploymentError) {
            throw new ApiRequestError(400, cause.code, cause.message)
          }
          throw cause
        }
      }
      try {
        const outcome = await state.deploy({
          ...(input.token !== undefined ? { token: input.token } : {}),
          accountId: input.accountId,
          ...(input.scriptName !== undefined ? { scriptName: input.scriptName } : {}),
          ...(input.rememberToken !== undefined ? { rememberToken: input.rememberToken } : {}),
          ...(input.replaceExisting !== undefined
            ? { replaceExisting: input.replaceExisting }
            : {}),
          ...(input.previewUrls !== undefined ? { previewUrls: input.previewUrls } : {}),
          ...(customDomain ? { customDomain } : {}),
          ...(input.disableWorkersDev !== undefined
            ? { disableWorkersDev: input.disableWorkersDev }
            : {}),
        })
        return c.json(outcome)
      } catch (cause) {
        if (cause instanceof RelayDeploymentError) {
          throw new ApiRequestError(400, cause.code, cause.message)
        }
        if (cause instanceof CloudflareError) cloudflareFailure(cause, state)
        if (cause instanceof Error && STATE_ERRORS.has(cause.message)) {
          throw new ApiRequestError(
            cause.message === 'token_required' ? 400 : 409,
            cause.message,
            stateErrorMessage(cause.message)
          )
        }
        state.log('cloudflare relay deployment failed', cause)
        throw new ApiRequestError(
          502,
          'deploy_failed',
          cause instanceof Error ? cause.message : String(cause)
        )
      }
    }
  )

  app.delete(
    '/v1/relay/cloudflare',
    describeRoute({
      tags: [CLOUDFLARE_TAG],
      operationId: 'forgetCloudflareToken',
      summary: 'Forget the stored Cloudflare API token',
      responses: responses(
        jsonResponse(
          resolver(claraHubCloudflareForgetResponseSchema),
          'Cloudflare deployment state'
        )
      ),
    }),
    (c) => c.json({ deployment: state.forgetToken() })
  )
}

function cloudflareFailure(cause: unknown, state: CloudflareDeploymentState): never {
  if (!(cause instanceof CloudflareError)) {
    state.log('cloudflare request failed', cause)
    throw new ApiRequestError(502, 'cloudflare_failed', 'The Cloudflare request failed')
  }
  if (cause.status === 401 || cause.status === 403) {
    throw new ApiRequestError(
      403,
      'cloudflare_unauthorized',
      'Cloudflare rejected the token or it lacks a required scope. The relay deployment needs Workers Scripts: Edit, Zone: Read, and Zone: Workers Routes: Edit.'
    )
  }
  if (cause.retryable) {
    throw new ApiRequestError(
      503,
      'cloudflare_unavailable',
      'Cloudflare is temporarily unavailable. Try again in a moment.'
    )
  }
  throw new ApiRequestError(502, 'cloudflare_failed', cause.message)
}

function isStateError(cause: unknown, message: string): boolean {
  return cause instanceof Error && cause.message === message
}

function tokenRequired(): ApiRequestError {
  return new ApiRequestError(400, 'token_required', 'Enter a Cloudflare API token')
}

function stateErrorMessage(code: string): string {
  switch (code) {
    case 'deploy_in_progress':
      return 'A relay deployment is already running'
    case 'env_managed':
      return 'Relay settings come from the environment. Remove CLARA_RELAY_URL, CLARA_RELAY_ROOM, and CLARA_AGENT_TOKEN before deploying from the panel.'
    case 'token_required':
      return 'Enter a Cloudflare API token'
    default:
      return 'The relay deployment could not start'
  }
}
