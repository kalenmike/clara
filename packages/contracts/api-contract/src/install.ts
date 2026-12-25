import { z } from 'zod'
import { adapterInstallMethodSchema, claraAdapterInstallManifestSchema } from './harness.ts'
import {
  claraRegistryProviderSchema,
  claraRegistryShadowSchema,
  claraRegistrySourceSchema,
} from './registry.ts'

const registrySectionSchema = z.enum(['core', 'interfaces', 'adapters', 'plugins', 'themes'])

export const claraInstallRegistryCandidateSchema = z
  .object({
    registryId: z.string(),
    provider: z.string(),
    section: registrySectionSchema,
    product: z.string(),
    version: z.string(),
    sourceUrl: z.string(),
    priority: z.number(),
    trusted: z.boolean(),
    signed: z.boolean(),
    stale: z.boolean(),
    selected: z.boolean(),
    shadowedBy: claraRegistryShadowSchema.optional(),
    manifestUrl: z.string(),
  })
  .meta({ id: 'ClaraInstallRegistryCandidate' })

export type ClaraInstallRegistryCandidate = z.infer<typeof claraInstallRegistryCandidateSchema>

export const claraInstallRegistryResolvedCandidateSchema = claraInstallRegistryCandidateSchema
  .extend({
    manifest: claraAdapterInstallManifestSchema,
    installUrl: z.string(),
  })
  .meta({ id: 'ClaraInstallRegistryResolvedCandidate' })

export type ClaraInstallRegistryResolvedCandidate = z.infer<
  typeof claraInstallRegistryResolvedCandidateSchema
>

export const claraInstallRegistryIgnoredSchema = z
  .object({
    registryId: z.string(),
    provider: z.string(),
    section: registrySectionSchema,
    product: z.string(),
    version: z.string(),
    reason: z.literal('untrusted-provider-owner'),
  })
  .meta({ id: 'ClaraInstallRegistryIgnored' })

export type ClaraInstallRegistryIgnored = z.infer<typeof claraInstallRegistryIgnoredSchema>

export const claraInstallRegistryEntrySchema = z
  .object({
    kind: z.string(),
    ok: z.boolean(),
    checkedAt: z.string(),
    registryId: z.string().optional(),
    provider: z.string().optional(),
    sourceUrl: z.string().optional(),
    priority: z.number().optional(),
    trusted: z.boolean().optional(),
    signed: z.boolean().optional(),
    stale: z.boolean().optional(),
    manifestUrl: z.string().optional(),
    manifest: claraAdapterInstallManifestSchema.optional(),
    installedVersion: z.string().optional(),
    installedRegistryId: z.string().optional(),
    installedProvider: z.string().optional(),
    installedSourceUrl: z.string().optional(),
    candidates: z.array(claraInstallRegistryResolvedCandidateSchema),
    shadowed: z.array(claraInstallRegistryResolvedCandidateSchema),
    ignored: z.array(claraInstallRegistryIgnoredSchema),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraInstallRegistryEntry' })

export type ClaraInstallRegistryEntry = z.infer<typeof claraInstallRegistryEntrySchema>

export const claraInstallRegistrySchema = z
  .object({
    provider: claraRegistryProviderSchema,
    checkedAt: z.string(),
    sources: z.array(claraRegistrySourceSchema),
    entries: z.array(claraInstallRegistryEntrySchema),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraInstallRegistry' })

export type ClaraInstallRegistry = z.infer<typeof claraInstallRegistrySchema>

export const claraInstallInfoSchema = z
  .object({
    enabled: z.boolean(),
    available: z.boolean(),
    reason: z.string().optional(),
    registry: claraInstallRegistrySchema,
  })
  .meta({ id: 'ClaraInstallInfo' })

export type ClaraInstallInfo = z.infer<typeof claraInstallInfoSchema>

export const claraInstallSshHostSchema = z
  .object({
    alias: z.string(),
    hostname: z.string(),
    user: z.string().optional(),
    port: z.number().int().optional(),
  })
  .meta({ id: 'ClaraInstallSshHost' })

export type ClaraInstallSshHost = z.infer<typeof claraInstallSshHostSchema>

export const claraInstallSshTargetsSchema = z
  .object({
    available: z.boolean(),
    reason: z.string().optional(),
    hosts: z.array(claraInstallSshHostSchema),
  })
  .meta({ id: 'ClaraInstallSshTargets' })

export type ClaraInstallSshTargets = z.infer<typeof claraInstallSshTargetsSchema>

export const claraInstallDockerContainerSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    image: z.string(),
    state: z.string(),
    project: z.string().optional(),
    service: z.string().optional(),
    gateways: z.array(z.string()).optional(),
  })
  .meta({ id: 'ClaraInstallDockerContainer' })

export type ClaraInstallDockerContainer = z.infer<typeof claraInstallDockerContainerSchema>

export const claraInstallDockerTargetsSchema = z
  .object({
    available: z.boolean(),
    reason: z.string().optional(),
    containers: z.array(claraInstallDockerContainerSchema),
  })
  .meta({ id: 'ClaraInstallDockerTargets' })

export type ClaraInstallDockerTargets = z.infer<typeof claraInstallDockerTargetsSchema>

export const claraInstallTargetsSchema = z
  .object({
    ssh: claraInstallSshTargetsSchema,
    docker: claraInstallDockerTargetsSchema,
  })
  .meta({ id: 'ClaraInstallTargets' })

export type ClaraInstallTargets = z.infer<typeof claraInstallTargetsSchema>

export const claraInstallHarnessSchema = z
  .object({
    kind: z.string(),
    installed: z.boolean(),
    version: z.string().optional(),
  })
  .meta({ id: 'ClaraInstallHarness' })

export type ClaraInstallHarness = z.infer<typeof claraInstallHarnessSchema>

export const claraInstallHarnessesSchema = z
  .object({ harnesses: z.array(claraInstallHarnessSchema) })
  .meta({ id: 'ClaraInstallHarnesses' })

export type ClaraInstallHarnesses = z.infer<typeof claraInstallHarnessesSchema>

export const claraAdapterInstallHostInputSchema = z
  .strictObject({
    alias: z.string().trim().min(1).max(128).optional(),
    hostname: z.string().trim().min(1).max(253).optional(),
    user: z.string().trim().min(1).max(64).optional(),
    port: z.number().int().optional(),
  })
  .meta({ id: 'ClaraAdapterInstallHostInput' })

export type ClaraAdapterInstallHostInput = z.infer<typeof claraAdapterInstallHostInputSchema>

export const claraAdapterInstallJobInputSchema = z
  .strictObject({
    kind: z.string().trim().min(1).max(64),
    method: adapterInstallMethodSchema,
    pairingCode: z.string().trim().min(1).max(4_096),
    host: claraAdapterInstallHostInputSchema.optional(),
    container: z.string().trim().min(1).max(128).optional(),
    opencodeUrl: z.string().trim().min(1).max(2_048).optional(),
    harnessPath: z.string().min(1).max(2_048).optional(),
    registryId: z.string().trim().min(1).max(32).optional(),
  })
  .meta({ id: 'ClaraAdapterInstallJobInput' })

export type ClaraAdapterInstallJobInput = z.infer<typeof claraAdapterInstallJobInputSchema>

export const claraAdapterInstallJobStateSchema = z.enum([
  'running',
  'succeeded',
  'failed',
  'cancelled',
])

export type ClaraAdapterInstallJobState = z.infer<typeof claraAdapterInstallJobStateSchema>

export const claraAdapterInstallJobSchema = z
  .object({
    id: z.string(),
    kind: z.string(),
    method: adapterInstallMethodSchema,
    target: z.string(),
    state: claraAdapterInstallJobStateSchema,
    startedAt: z.string(),
    finishedAt: z.string().optional(),
    exitCode: z.number().int().optional(),
    lines: z.array(z.string()),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraAdapterInstallJob' })

export type ClaraAdapterInstallJob = z.infer<typeof claraAdapterInstallJobSchema>

export const claraAdapterInstallJobCancelResponseSchema = z
  .object({ ok: z.literal(true) })
  .meta({ id: 'ClaraAdapterInstallJobCancelResponse' })

export type ClaraAdapterInstallJobCancelResponse = z.infer<
  typeof claraAdapterInstallJobCancelResponseSchema
>
