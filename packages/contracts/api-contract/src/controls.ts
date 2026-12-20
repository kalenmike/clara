import { z } from 'zod'
import {
  claraHubCasesControlSchema,
  claraHubCasesTargetSchema,
  claraHubConfigInfoSchema,
  claraHubControlsSchema,
  claraHubLocalAccessModeSchema,
  claraHubRelayDeploymentSchema,
} from './hub-status.ts'

const MAX_RELAY_TOKEN_LENGTH = 4_096
const MAX_RELAY_URL_LENGTH = 2_048
const MAX_CLOUDFLARE_TOKEN_LENGTH = 4_096
const MAX_CASES_NAME_LENGTH = 200
const MAX_CASES_THRESHOLD = 1_000
const MAX_CASES_MIN_SUMMARY_INTERVAL_MS = 7 * 24 * 60 * 60 * 1_000
const MAX_SYNC_INTERVAL_MS = 15 * 60_000
const MIN_SYNC_INTERVAL_MS = 5_000

export const claraHubControlsResponseSchema = z
  .object({ controls: claraHubControlsSchema })
  .meta({ id: 'ClaraHubControlsResponse' })

export type ClaraHubControlsResponse = z.infer<typeof claraHubControlsResponseSchema>

export const claraHubFeatureUpdateSchema = z
  .strictObject({ enabled: z.boolean() })
  .meta({ id: 'ClaraHubFeatureUpdate' })

export type ClaraHubFeatureUpdate = z.infer<typeof claraHubFeatureUpdateSchema>

export const claraHubAgentStoppedUpdateSchema = z
  .strictObject({ stopped: z.boolean() })
  .meta({ id: 'ClaraHubAgentStoppedUpdate' })

export type ClaraHubAgentStoppedUpdate = z.infer<typeof claraHubAgentStoppedUpdateSchema>

export const claraHubMonitoringUpdateSchema = z
  .strictObject({ enabled: z.boolean() })
  .meta({ id: 'ClaraHubMonitoringUpdate' })

export type ClaraHubMonitoringUpdate = z.infer<typeof claraHubMonitoringUpdateSchema>

export const claraHubSyncUpdateSchema = z
  .strictObject({
    enabled: z.boolean(),
    intervalMs: z.number().int().min(MIN_SYNC_INTERVAL_MS).max(MAX_SYNC_INTERVAL_MS),
  })
  .meta({ id: 'ClaraHubSyncUpdate' })

export type ClaraHubSyncUpdate = z.infer<typeof claraHubSyncUpdateSchema>

export const claraHubConfigUpdateSchema = z
  .strictObject({
    localAccess: claraHubLocalAccessModeSchema.optional(),
    localBindHost: z.string().nullable().optional(),
    pairingBaseUrl: z.string().nullable().optional(),
    vapidSubject: z.string().nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide localAccess, localBindHost, pairingBaseUrl, or vapidSubject',
  })
  .meta({ id: 'ClaraHubConfigUpdate' })

export type ClaraHubConfigUpdate = z.infer<typeof claraHubConfigUpdateSchema>

export const claraHubConfigResponseSchema = z
  .object({ config: claraHubConfigInfoSchema })
  .meta({ id: 'ClaraHubConfigResponse' })

export type ClaraHubConfigResponse = z.infer<typeof claraHubConfigResponseSchema>

const relayTokenSchema = z
  .string()
  .min(1)
  .max(MAX_RELAY_TOKEN_LENGTH)
  .refine((value) => value.trim().length > 0, { message: 'The relay hub token cannot be empty' })

export const claraHubRelayUpdateSchema = z
  .strictObject({
    url: z.string().max(MAX_RELAY_URL_LENGTH).optional(),
    agentToken: relayTokenSchema.optional(),
  })
  .refine((value) => value.url !== undefined || value.agentToken !== undefined, {
    message: 'Provide url or agentToken',
  })
  .meta({ id: 'ClaraHubRelayUpdate' })

export type ClaraHubRelayUpdate = z.infer<typeof claraHubRelayUpdateSchema>

export const claraHubRelayMutationResponseSchema = z
  .object({ config: claraHubConfigInfoSchema })
  .meta({ id: 'ClaraHubRelayMutationResponse' })

export type ClaraHubRelayMutationResponse = z.infer<typeof claraHubRelayMutationResponseSchema>

export const claraHubPushStorageSchema = z
  .object({
    available: z.boolean(),
    subscriptions: z.number().int().nonnegative(),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraHubPushStorage' })

export type ClaraHubPushStorage = z.infer<typeof claraHubPushStorageSchema>

export const claraHubPushStorageResponseSchema = z
  .object({ storage: claraHubPushStorageSchema })
  .meta({ id: 'ClaraHubPushStorageResponse' })

export type ClaraHubPushStorageResponse = z.infer<typeof claraHubPushStorageResponseSchema>

export const claraHubHistoryUpdateSchema = z
  .strictObject({
    enabled: z.boolean().optional(),
    archiveSealDays: z.number().int().min(0).optional(),
    retentionDays: z.number().int().min(0).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide enabled, archiveSealDays, or retentionDays',
  })
  .meta({ id: 'ClaraHubHistoryUpdate' })

export type ClaraHubHistoryUpdate = z.infer<typeof claraHubHistoryUpdateSchema>

export const claraHubCasesUpdateSchema = z
  .strictObject({
    enabled: z.boolean().optional(),
    target: claraHubCasesTargetSchema.optional(),
    adapterId: z.string().max(MAX_CASES_NAME_LENGTH).optional(),
    provider: z.string().max(MAX_CASES_NAME_LENGTH).optional(),
    model: z.string().max(MAX_CASES_NAME_LENGTH).optional(),
    userTurnThreshold: z.number().int().min(1).max(MAX_CASES_THRESHOLD).optional(),
    assistantMessageInterval: z.number().int().min(1).max(MAX_CASES_THRESHOLD).optional(),
    minSummaryIntervalMs: z.number().int().min(0).max(MAX_CASES_MIN_SUMMARY_INTERVAL_MS).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide a Case setting',
  })
  .meta({ id: 'ClaraHubCasesUpdate' })

export type ClaraHubCasesUpdate = z.infer<typeof claraHubCasesUpdateSchema>

export const claraHubCasesResponseSchema = z
  .object({ cases: claraHubCasesControlSchema })
  .meta({ id: 'ClaraHubCasesResponse' })

export type ClaraHubCasesResponse = z.infer<typeof claraHubCasesResponseSchema>

export const claraHubCasesCatalogModelSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    providerID: z.string(),
    enabled: z.boolean(),
  })
  .meta({ id: 'ClaraHubCasesCatalogModel' })

export type ClaraHubCasesCatalogModel = z.infer<typeof claraHubCasesCatalogModelSchema>

export const claraHubCasesCatalogProviderSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    models: z.array(claraHubCasesCatalogModelSchema),
  })
  .meta({ id: 'ClaraHubCasesCatalogProvider' })

export type ClaraHubCasesCatalogProvider = z.infer<typeof claraHubCasesCatalogProviderSchema>

export const claraHubCasesCatalogSchema = z
  .object({
    adapterId: z.string(),
    providers: z.array(claraHubCasesCatalogProviderSchema),
  })
  .meta({ id: 'ClaraHubCasesCatalog' })

export type ClaraHubCasesCatalog = z.infer<typeof claraHubCasesCatalogSchema>

const cloudflareTokenSchema = z.string().max(MAX_CLOUDFLARE_TOKEN_LENGTH)
const cloudflareAccountIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/)
const cloudflareZoneIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)

export const claraHubCloudflareAccountSchema = z
  .object({ id: z.string(), name: z.string() })
  .meta({ id: 'ClaraHubCloudflareAccount' })

export type ClaraHubCloudflareAccount = z.infer<typeof claraHubCloudflareAccountSchema>

export const claraHubCloudflareAccountsResponseSchema = z
  .object({ accounts: z.array(claraHubCloudflareAccountSchema) })
  .meta({ id: 'ClaraHubCloudflareAccountsResponse' })

export type ClaraHubCloudflareAccountsResponse = z.infer<
  typeof claraHubCloudflareAccountsResponseSchema
>

export const claraHubCloudflareAccountsRequestSchema = z
  .strictObject({ token: cloudflareTokenSchema.optional() })
  .meta({ id: 'ClaraHubCloudflareAccountsRequest' })

export type ClaraHubCloudflareAccountsRequest = z.infer<
  typeof claraHubCloudflareAccountsRequestSchema
>

export const claraHubCloudflareZoneSchema = z
  .object({ id: z.string(), name: z.string() })
  .meta({ id: 'ClaraHubCloudflareZone' })

export type ClaraHubCloudflareZone = z.infer<typeof claraHubCloudflareZoneSchema>

export const claraHubCloudflareZonesResponseSchema = z
  .object({ zones: z.array(claraHubCloudflareZoneSchema) })
  .meta({ id: 'ClaraHubCloudflareZonesResponse' })

export type ClaraHubCloudflareZonesResponse = z.infer<typeof claraHubCloudflareZonesResponseSchema>

export const claraHubCloudflareZonesRequestSchema = z
  .strictObject({
    token: cloudflareTokenSchema.optional(),
    accountId: cloudflareAccountIdSchema,
  })
  .meta({ id: 'ClaraHubCloudflareZonesRequest' })

export type ClaraHubCloudflareZonesRequest = z.infer<typeof claraHubCloudflareZonesRequestSchema>

export const claraHubCloudflareDeployRequestSchema = z
  .strictObject({
    token: cloudflareTokenSchema.optional(),
    accountId: cloudflareAccountIdSchema,
    scriptName: z.string().optional(),
    rememberToken: z.boolean().optional(),
    replaceExisting: z.boolean().optional(),
    previewUrls: z.boolean().optional(),
    customDomain: z
      .strictObject({
        hostname: z.string(),
        zoneId: cloudflareZoneIdSchema.optional(),
      })
      .optional(),
    disableWorkersDev: z.boolean().optional(),
  })
  .meta({ id: 'ClaraHubCloudflareDeployRequest' })

export type ClaraHubCloudflareDeployRequest = z.infer<typeof claraHubCloudflareDeployRequestSchema>

export const claraHubCloudflareDeployResponseSchema = z
  .object({
    deployment: claraHubRelayDeploymentSchema,
    warning: z.string().optional(),
  })
  .meta({ id: 'ClaraHubCloudflareDeployResponse' })

export type ClaraHubCloudflareDeployResponse = z.infer<
  typeof claraHubCloudflareDeployResponseSchema
>

export const claraHubCloudflareForgetResponseSchema = z
  .object({ deployment: claraHubRelayDeploymentSchema })
  .meta({ id: 'ClaraHubCloudflareForgetResponse' })

export type ClaraHubCloudflareForgetResponse = z.infer<
  typeof claraHubCloudflareForgetResponseSchema
>
