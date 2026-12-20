import type { Hono } from 'hono'
import { describeRoute, resolver, validator } from 'hono-openapi'
import {
  claraClientsSnapshotSchema,
  claraDeviceAliasRequestSchema,
  claraDeviceAliasResponseSchema,
  claraDeviceMutationResponseSchema,
  claraDevicePairingCancelResponseSchema,
  claraDevicePairingRequestSchema,
  claraDevicePairingResponseSchema,
  claraDevicesResponseSchema,
  claraDevicesRevokeAllResponseSchema,
} from '@clara/api-contract'
import { MAX_DEVICE_ALIAS_LENGTH } from '@clara/shared-types'
import { buildClientStatusSnapshot } from '../../client-status.ts'
import { buildClaraDevicesResponse } from '../../hub/devices.ts'
import { readControlFailure } from '../../panel/controls.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../context.ts'
import { jsonResponse, responses } from '../schemas.ts'
import { invalidBodyHook } from '../validation.ts'

const ACCESS_TAG = 'access'

export function registerAccessRoutes(
  app: Hono<{ Variables: ApiVariables }>,
  deps: ApiDependencies
): void {
  app.get(
    '/v1/clients',
    describeRoute({
      tags: [ACCESS_TAG],
      operationId: 'getClientsSnapshot',
      summary: 'Read the focused browser client status snapshot',
      description:
        'Returns live paired browser connections, pending pairing attempts, paired devices, ' +
        'and the current traffic monitoring state.',
      responses: responses(
        jsonResponse(resolver(claraClientsSnapshotSchema), 'Browser client status snapshot')
      ),
    }),
    (c) => {
      const source = deps.access?.clientStatus?.()
      if (!source) {
        throw new ApiRequestError(503, 'clients_unavailable', 'Hub client status is unavailable')
      }
      return c.json(buildClientStatusSnapshot(source))
    }
  )

  app.get(
    '/v1/devices',
    describeRoute({
      tags: [ACCESS_TAG],
      operationId: 'listDevices',
      summary: 'List paired client devices',
      description:
        'Returns every stored client device, including revoked records, with live session counts.',
      responses: responses(jsonResponse(resolver(claraDevicesResponseSchema), 'Paired devices')),
    }),
    (c) => {
      const source = deps.access?.deviceStatus?.()
      if (!source) {
        throw new ApiRequestError(503, 'devices_unavailable', 'Hub device status is unavailable')
      }
      return c.json(buildClaraDevicesResponse(source))
    }
  )

  app.post(
    '/v1/devices/pairings',
    describeRoute({
      tags: [ACCESS_TAG],
      operationId: 'createDevicePairing',
      summary: 'Create a one-time browser pairing code',
      description:
        'Issues a one-time browser enrollment link, code, and fingerprint. The client works ' +
        'over the relay unless `localOnly` is set or the relay token is missing.',
      responses: responses(
        jsonResponse(resolver(claraDevicePairingResponseSchema), 'Browser pairing')
      ),
    }),
    validator('json', claraDevicePairingRequestSchema, invalidBodyHook),
    async (c) => {
      const input = c.req.valid('json')
      const createPairing = requireOperation(
        deps.access?.createDevicePairing,
        'Browser pairing is not available on this hub'
      )
      try {
        return c.json(await createPairing(input))
      } catch (cause) {
        throw toApiError(cause)
      }
    }
  )

  app.delete(
    '/v1/devices/pairings/:pairingId',
    describeRoute({
      tags: [ACCESS_TAG],
      operationId: 'cancelDevicePairing',
      summary: 'Cancel an unused browser pairing code',
      responses: responses(
        jsonResponse(claraDevicePairingCancelResponseSchema, 'Browser pairing cancelled')
      ),
    }),
    (c) => {
      const cancelPairing = requireOperation(
        deps.access?.cancelDevicePairing,
        'Browser pairing is not available on this hub'
      )
      try {
        cancelPairing(c.req.param('pairingId') ?? '')
      } catch (cause) {
        throw toApiError(cause)
      }
      return c.json({ ok: true })
    }
  )

  app.post(
    '/v1/devices/revoke-all',
    describeRoute({
      tags: [ACCESS_TAG],
      operationId: 'revokeAllDevices',
      summary: 'Revoke every paired client device',
      description:
        'Revokes every active device, drops live client sessions and push routes, and clears ' +
        'pending browser pairing codes immediately.',
      responses: responses(
        jsonResponse(resolver(claraDevicesRevokeAllResponseSchema), 'Devices revoked')
      ),
    }),
    (c) => {
      const revokeAll = requireOperation(
        deps.access?.revokeAllDevices,
        'Device controls are not available on this hub'
      )
      try {
        return c.json(revokeAll())
      } catch (cause) {
        throw toApiError(cause)
      }
    }
  )

  app.patch(
    '/v1/devices/:id',
    describeRoute({
      tags: [ACCESS_TAG],
      operationId: 'setDeviceAlias',
      summary: 'Set or clear a paired device alias',
      description:
        'Trims the alias, or clears it with null. Aliases may be at most 64 characters; the ' +
        'enrolled label stays immutable.',
      responses: responses(
        jsonResponse(resolver(claraDeviceAliasResponseSchema), 'Device alias updated')
      ),
    }),
    validator('json', claraDeviceAliasRequestSchema, invalidBodyHook),
    (c) => {
      const { alias } = c.req.valid('json')
      if (alias !== null && alias.trim().length > MAX_DEVICE_ALIAS_LENGTH) {
        throw new ApiRequestError(
          400,
          'invalid_body',
          `Device aliases may be at most ${MAX_DEVICE_ALIAS_LENGTH} characters`
        )
      }
      const setAlias = requireOperation(
        deps.access?.setDeviceAlias,
        'Device controls are not available on this hub'
      )
      try {
        const updated = setAlias(c.req.param('id') ?? '', alias)
        if (!updated) throw missingDevice()
        return c.json({ id: updated.id, alias: updated.alias })
      } catch (cause) {
        throw toApiError(cause)
      }
    }
  )

  app.delete(
    '/v1/devices/:id',
    describeRoute({
      tags: [ACCESS_TAG],
      operationId: 'revokeDevice',
      summary: 'Revoke a paired client device',
      description:
        'Revokes the device, ends its live sessions, and clears its push routes. The record ' +
        'stays listed as forgotten until purged.',
      responses: responses(
        jsonResponse(resolver(claraDeviceMutationResponseSchema), 'Device revoked')
      ),
    }),
    (c) => {
      const revokeDevice = requireOperation(
        deps.access?.revokeDevice,
        'Device controls are not available on this hub'
      )
      try {
        const device = revokeDevice(c.req.param('id') ?? '')
        if (!device) throw missingDevice()
        return c.json({ id: device.id })
      } catch (cause) {
        throw toApiError(cause)
      }
    }
  )

  app.post(
    '/v1/devices/:id/purge',
    describeRoute({
      tags: [ACCESS_TAG],
      operationId: 'purgeDevice',
      summary: 'Delete a revoked client device record',
      description:
        'Removes a forgotten device record permanently. An active device must be revoked first.',
      responses: responses(
        jsonResponse(resolver(claraDeviceMutationResponseSchema), 'Device deleted')
      ),
    }),
    (c) => {
      const purgeDevice = requireOperation(
        deps.access?.purgeDevice,
        'Device controls are not available on this hub'
      )
      try {
        const device = purgeDevice(c.req.param('id') ?? '')
        if (!device) throw missingDevice()
        return c.json({ id: device.id })
      } catch (cause) {
        throw toApiError(cause)
      }
    }
  )
}

function requireOperation<T>(operation: T | undefined, message: string): T {
  if (!operation) {
    throw new ApiRequestError(503, 'controls_unavailable', message)
  }
  return operation
}

function missingDevice(): ApiRequestError {
  return new ApiRequestError(404, 'not_found', 'That device no longer exists')
}

function toApiError(cause: unknown): unknown {
  if (cause instanceof ApiRequestError) return cause
  const failure = readControlFailure(cause)
  if (failure) return new ApiRequestError(failure.status, failure.code, failure.message)
  return cause
}
