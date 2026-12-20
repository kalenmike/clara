import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import { z } from 'zod'
import {
  claraSshLinkListSchema,
  claraSshLinkLogsResponseSchema,
  claraSshLinkRemoveResponseSchema,
  claraSshLinkResponseSchema,
  type ClaraSshLinkInput,
  type ClaraSshLinkUpdate,
} from '@clara/api-contract'
import { readControlFailure, type PanelSshLinkLogQuery } from '../../panel/controls.ts'
import {
  validateLinkId,
  validateSshLinkCreate,
  validateSshLinkUpdate,
} from '../../ssh/validation.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses, statusResponses } from '../schemas.ts'
import { invalidBodyHook } from '../validation.ts'
import type { SshLinkService } from '../../ssh/service.ts'

const SSH_TAG = 'ssh-links'
const MAX_SSH_LINK_LOG_QUERY_LENGTH = 500

const unknownBodySchema = z.record(z.string(), z.unknown())

export function registerSshLinkRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  function service(): SshLinkService {
    const current = deps.sshLinks?.()
    if (!current) {
      throw new ApiRequestError(
        503,
        'ssh_links_unavailable',
        'SSH host links are unavailable on this hub'
      )
    }
    return current
  }

  app.get(
    '/v1/ssh-links',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'listSshLinks',
      summary: 'List hub-owned SSH reverse-forward host links',
      responses: responses(jsonResponse(resolver(claraSshLinkListSchema), 'SSH host links')),
    }),
    async (c) => mapControl(() => c.json(service().list()))
  )

  app.post(
    '/v1/ssh-links',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'createSshLink',
      summary: 'Create an SSH reverse-forward host link',
      responses: responses(jsonResponse(resolver(claraSshLinkResponseSchema), 'SSH host link')),
    }),
    validator('json', unknownBodySchema, invalidBodyHook),
    async (c) => {
      const body = c.req.valid('json')
      validateSshLinkCreate(body)
      return mapControl(async () => c.json(await service().create(body as ClaraSshLinkInput)))
    }
  )

  app.get(
    '/v1/ssh-links/:id',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'getSshLink',
      summary: 'Read one SSH host link',
      responses: responses(jsonResponse(resolver(claraSshLinkResponseSchema), 'SSH host link')),
    }),
    async (c) => {
      const id = validateLinkId(c.req.param('id'))
      const link = service()
        .list()
        .links.find((entry) => entry.id === id)
      if (!link) {
        throw new ApiRequestError(404, 'ssh_link_not_found', 'That SSH host link no longer exists')
      }
      return c.json({ link })
    }
  )

  app.patch(
    '/v1/ssh-links/:id',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'updateSshLink',
      summary: 'Edit one SSH host link',
      responses: responses(jsonResponse(resolver(claraSshLinkResponseSchema), 'SSH host link')),
    }),
    validator('json', unknownBodySchema, invalidBodyHook),
    async (c) => {
      const id = validateLinkId(c.req.param('id'))
      const body = c.req.valid('json')
      validateSshLinkUpdate(body)
      return mapControl(async () => c.json(await service().update(id, body as ClaraSshLinkUpdate)))
    }
  )

  app.delete(
    '/v1/ssh-links/:id',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'removeSshLink',
      summary: 'Remove one SSH host link',
      responses: statusResponses(
        200,
        jsonResponse(claraSshLinkRemoveResponseSchema, 'SSH host link removed')
      ),
    }),
    async (c) => {
      const id = validateLinkId(c.req.param('id'))
      return mapControl(async () => c.json(await service().remove(id)))
    }
  )

  app.get(
    '/v1/ssh-links/:id/logs',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'getSshLinkLogs',
      summary: 'Read bounded SSH link and managed-adapter log entries',
      responses: responses(
        jsonResponse(resolver(claraSshLinkLogsResponseSchema), 'SSH host link logs')
      ),
    }),
    async (c) => {
      const id = validateLinkId(c.req.param('id'))
      const query = sshLinkLogQuery(new URL(c.req.url).searchParams)
      if ('message' in query) {
        throw new ApiRequestError(400, 'invalid_query', query.message)
      }
      return mapControl(async () => c.json(await service().logs(id, query.value)))
    }
  )

  app.post(
    '/v1/ssh-links/:id/open',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'openSshLink',
      summary: 'Open an SSH host link',
      responses: responses(jsonResponse(resolver(claraSshLinkResponseSchema), 'SSH host link')),
    }),
    async (c) => {
      const id = validateLinkId(c.req.param('id'))
      return mapControl(async () => c.json(await service().open(id)))
    }
  )

  app.post(
    '/v1/ssh-links/:id/close',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'closeSshLink',
      summary: 'Close an SSH host link',
      responses: responses(jsonResponse(resolver(claraSshLinkResponseSchema), 'SSH host link')),
    }),
    async (c) => {
      const id = validateLinkId(c.req.param('id'))
      return mapControl(async () => c.json(await service().close(id)))
    }
  )

  app.post(
    '/v1/ssh-links/:id/refresh',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'refreshSshLink',
      summary: 'Refresh an SSH host link',
      responses: responses(jsonResponse(resolver(claraSshLinkResponseSchema), 'SSH host link')),
    }),
    async (c) => {
      const id = validateLinkId(c.req.param('id'))
      return mapControl(async () => c.json(await service().refresh(id)))
    }
  )

  app.post(
    '/v1/ssh-links/:id/adapters/:harnessId/start',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'startSshLinkAdapter',
      summary: 'Start one adapter attached to an SSH host link',
      responses: responses(jsonResponse(resolver(claraSshLinkResponseSchema), 'SSH host link')),
    }),
    async (c) => {
      const id = validateLinkId(c.req.param('id'))
      const harnessId = c.req.param('harnessId')
      return mapControl(async () => c.json(await service().startAdapter(id, harnessId)))
    }
  )

  app.post(
    '/v1/ssh-links/:id/adapters/:harnessId/stop',
    describeRoute({
      tags: [SSH_TAG],
      operationId: 'stopSshLinkAdapter',
      summary: 'Stop one adapter attached to an SSH host link',
      responses: responses(jsonResponse(resolver(claraSshLinkResponseSchema), 'SSH host link')),
    }),
    async (c) => {
      const id = validateLinkId(c.req.param('id'))
      const harnessId = c.req.param('harnessId')
      return mapControl(async () => c.json(await service().stopAdapter(id, harnessId)))
    }
  )
}

function sshLinkLogQuery(
  params: URLSearchParams
): { value: PanelSshLinkLogQuery } | { message: string } {
  const value: PanelSshLinkLogQuery = {}
  const source = params.get('source')
  if (source !== null) {
    if (source !== 'link' && source !== 'adapter') {
      return { message: 'The log source must be link or adapter' }
    }
    value.source = source
  }
  const harnessId = params.get('harnessId')
  if (harnessId !== null) {
    const trimmed = harnessId.trim()
    if (!trimmed || trimmed.length > 128) return { message: 'Invalid harnessId' }
    value.harnessId = trimmed
  }
  const limit = params.get('limit')
  if (limit !== null) {
    if (!/^\d+$/.test(limit)) return { message: 'Invalid limit' }
    const parsed = Number(limit)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_SSH_LINK_LOG_QUERY_LENGTH) {
      return { message: `Limit must be between 1 and ${MAX_SSH_LINK_LOG_QUERY_LENGTH}` }
    }
    value.limit = parsed
  }
  return { value }
}

async function mapControl<T>(operation: () => T | Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (cause) {
    const failure = readControlFailure(cause)
    if (failure) {
      throw new ApiRequestError(failure.status, failure.code, failure.message)
    }
    throw cause
  }
}
