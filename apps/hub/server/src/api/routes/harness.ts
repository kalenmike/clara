import { describeRoute, resolver, validator } from 'hono-openapi'
import type { Hono } from 'hono'
import { z } from 'zod'
import {
  claraAdapterInstallManifestResponseSchema,
  claraHarnessPairingCancelResponseSchema,
  claraHarnessPairingRequestSchema,
  claraHarnessPairingResponseSchema,
} from '@clara/api-contract'
import { readInstallFailure } from '@clara/adapter-install'
import { readControlFailure } from '../../panel/controls.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses } from '../schemas.ts'
import { invalidBodyHook } from '../validation.ts'

const adapterManifestQuery = z.object({
  registryId: z.string().trim().min(1).max(32).optional(),
})

export function registerHarnessRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/harness/adapters/:kind',
    describeRoute({
      tags: ['harness'],
      operationId: 'getAdapterManifest',
      summary: 'Read one adapter release manifest',
      description:
        'Returns the registry manifest the hub would use for an adapter install. The hub ' +
        'never downloads the artifact. Pass `registryId` to choose a resolved source.',
      responses: responses(
        jsonResponse(resolver(claraAdapterInstallManifestResponseSchema), 'Adapter manifest')
      ),
    }),
    validator('query', adapterManifestQuery),
    async (c) => {
      if (!deps.adapterManifest) {
        throw new ApiRequestError(
          503,
          'install_unavailable',
          'Adapter setup is not available on this hub.'
        )
      }
      try {
        const { registryId } = c.req.valid('query')
        return c.json(await deps.adapterManifest(c.req.param('kind'), registryId))
      } catch (cause) {
        const failure = readInstallFailure(cause) ?? readControlFailure(cause)
        if (failure) {
          throw new ApiRequestError(failure.status, failure.code, failure.message)
        }
        throw cause
      }
    }
  )

  app.post(
    '/v1/harness/pairings',
    describeRoute({
      tags: ['harness'],
      operationId: 'createHarnessPairing',
      summary: 'Create a one-time adapter pairing',
      description:
        'Issues a pairing code and the install command for a harness adapter. The hub never ' +
        'runs the install; the person runs it on the machine that hosts the harness.',
      responses: responses(
        jsonResponse(resolver(claraHarnessPairingResponseSchema), 'Adapter pairing offer')
      ),
    }),
    validator('json', claraHarnessPairingRequestSchema, invalidBodyHook),
    async (c) => {
      const input = c.req.valid('json')
      if (!deps.createAdapterPairing) {
        throw new ApiRequestError(
          503,
          'install_unavailable',
          'Adapter setup is not available on this hub.'
        )
      }
      try {
        return c.json(await deps.createAdapterPairing(input))
      } catch (cause) {
        const failure = readInstallFailure(cause) ?? readControlFailure(cause)
        if (failure) {
          throw new ApiRequestError(failure.status, failure.code, failure.message)
        }
        throw cause
      }
    }
  )

  app.delete(
    '/v1/harness/pairings/:id',
    describeRoute({
      tags: ['harness'],
      operationId: 'cancelHarnessPairing',
      summary: 'Cancel an unused adapter pairing',
      responses: responses(
        jsonResponse(claraHarnessPairingCancelResponseSchema, 'Adapter pairing cancelled')
      ),
    }),
    async (c) => {
      const cancel = deps.access?.cancelAdapterPairing
      if (!cancel) {
        throw new ApiRequestError(
          503,
          'install_unavailable',
          'Adapter setup is not available on this hub.'
        )
      }
      try {
        await cancel(c.req.param('id') ?? '')
      } catch (cause) {
        const failure = readInstallFailure(cause) ?? readControlFailure(cause)
        if (failure) {
          throw new ApiRequestError(failure.status, failure.code, failure.message)
        }
        throw cause
      }
      return c.json({ ok: true })
    }
  )
}
