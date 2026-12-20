import { z } from 'zod'
import {
  claraHubConnectionTransportSchema,
  claraHubDeviceClassSchema,
  claraHubDeviceInfoSchema,
  claraHubTransportSchema,
} from './hub-status.ts'

export const claraClientStatusTrafficSchema = z
  .enum(['available', 'unavailable'])
  .meta({ id: 'ClaraClientStatusTraffic' })

export type ClaraClientStatusTraffic = z.infer<typeof claraClientStatusTrafficSchema>

export const claraClientStatusDeviceStateSchema = z
  .enum(['online', 'offline', 'forgotten'])
  .meta({ id: 'ClaraClientStatusDeviceState' })

export type ClaraClientStatusDeviceState = z.infer<typeof claraClientStatusDeviceStateSchema>

/** One live paired browser client connection. */
export const claraClientStatusConnectionSchema = z
  .object({
    /** Ephemeral connection id, unique only while the connection is live. */
    sid: z.string(),
    deviceId: z.string(),
    deviceLabel: z.string(),
    deviceAlias: z.string().optional(),
    deviceClass: claraHubDeviceClassSchema.optional(),
    transport: claraHubConnectionTransportSchema,
    connectedAt: z.string(),
    lastSeenAt: z.string(),
    idleMs: z.number(),
    requests: z.number(),
    requestsTotal: z.number().optional(),
    bytesIn: z.number().optional(),
    bytesOut: z.number().optional(),
    holdPhone: z.boolean(),
  })
  .meta({ id: 'ClaraClientStatusConnection' })

export type ClaraClientStatusConnection = z.infer<typeof claraClientStatusConnectionSchema>

/** One live pairing attempt, before a client becomes a paired device. */
export const claraClientStatusPairingSchema = z
  .object({
    sid: z.string(),
    deviceClass: claraHubDeviceClassSchema.optional(),
    transport: claraHubConnectionTransportSchema,
    connectedAt: z.string(),
    lastSeenAt: z.string(),
    idleMs: z.number(),
    holdPhone: z.boolean(),
  })
  .meta({ id: 'ClaraClientStatusPairing' })

export type ClaraClientStatusPairing = z.infer<typeof claraClientStatusPairingSchema>

/** A paired client device, including offline and forgotten records. */
export const claraClientStatusDeviceSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    alias: z.string().optional(),
    deviceClass: claraHubDeviceClassSchema.optional(),
    /** Last known transport while offline or forgotten. */
    lastTransport: claraHubConnectionTransportSchema.optional(),
    lastSeenAt: z.string().optional(),
    state: claraClientStatusDeviceStateSchema,
  })
  .meta({ id: 'ClaraClientStatusDevice' })

export type ClaraClientStatusDevice = z.infer<typeof claraClientStatusDeviceSchema>

/**
 * The host-local client view returned by `GET /v1/clients`. Counts are by
 * paired client device: several live connections from one device count once.
 */
export const claraClientsSnapshotSchema = z
  .object({
    schemaVersion: z.literal(2),
    generatedAt: z.string(),
    activePairedDevices: z.number().int().min(0),
    connectedPairedDevices: z.number().int().min(0),
    traffic: claraClientStatusTrafficSchema,
    clients: z.array(claraClientStatusConnectionSchema),
    devices: z.array(claraClientStatusDeviceSchema),
    pairing: z.array(claraClientStatusPairingSchema),
  })
  .meta({ id: 'ClaraClientsSnapshot' })

export type ClaraClientsSnapshot = z.infer<typeof claraClientsSnapshotSchema>

export const claraDevicesResponseSchema = z
  .object({
    generatedAt: z.string(),
    devices: z.array(claraHubDeviceInfoSchema),
  })
  .meta({ id: 'ClaraDevicesResponse' })

export type ClaraDevicesResponse = z.infer<typeof claraDevicesResponseSchema>

/** Request body for `POST /v1/devices/pairings`. Unknown fields are rejected. */
export const claraDevicePairingRequestSchema = z
  .strictObject({
    localOnly: z.boolean().optional(),
  })
  .meta({ id: 'ClaraDevicePairingRequest' })

export type ClaraDevicePairingRequest = z.infer<typeof claraDevicePairingRequestSchema>

/** A one-time browser enrollment capability created by the hub. */
export const claraDevicePairingSchema = z
  .object({
    id: z.string(),
    code: z.string(),
    link: z.string(),
    wsUrl: z.string(),
    room: z.string(),
    transport: claraHubTransportSchema,
    fingerprint: z.string(),
    expiresAt: z.string(),
  })
  .meta({ id: 'ClaraDevicePairing' })

export type ClaraDevicePairing = z.infer<typeof claraDevicePairingSchema>

export const claraDevicePairingResponseSchema = z
  .object({
    pairing: claraDevicePairingSchema,
  })
  .meta({ id: 'ClaraDevicePairingResponse' })

export type ClaraDevicePairingResponse = z.infer<typeof claraDevicePairingResponseSchema>

export const claraDevicePairingCancelResponseSchema = z
  .object({
    ok: z.literal(true),
  })
  .meta({ id: 'ClaraDevicePairingCancelResponse' })

export type ClaraDevicePairingCancelResponse = z.infer<
  typeof claraDevicePairingCancelResponseSchema
>

/**
 * Rename a paired device, or clear the alias with `null`. The hub trims the
 * value and rejects aliases longer than 64 characters, so the length rule is
 * enforced by the route rather than this schema.
 */
export const claraDeviceAliasRequestSchema = z
  .strictObject({
    alias: z.string().nullable(),
  })
  .meta({ id: 'ClaraDeviceAliasRequest' })

export type ClaraDeviceAliasRequest = z.infer<typeof claraDeviceAliasRequestSchema>

export const claraDeviceAliasResponseSchema = z
  .object({
    id: z.string(),
    alias: z.string().nullable(),
  })
  .meta({ id: 'ClaraDeviceAliasResponse' })

export type ClaraDeviceAliasResponse = z.infer<typeof claraDeviceAliasResponseSchema>

export const claraDeviceMutationResponseSchema = z
  .object({
    id: z.string(),
  })
  .meta({ id: 'ClaraDeviceMutationResponse' })

export type ClaraDeviceMutationResponse = z.infer<typeof claraDeviceMutationResponseSchema>

export const claraDevicesRevokeAllResponseSchema = z
  .object({
    revoked: z.number().int().min(0),
  })
  .meta({ id: 'ClaraDevicesRevokeAllResponse' })

export type ClaraDevicesRevokeAllResponse = z.infer<typeof claraDevicesRevokeAllResponseSchema>
