import { z } from 'zod'
import {
  claraRunnerDeviceSchema,
  claraRunnerEngineSchema,
  claraRunnerSnapshotSchema,
} from './host.ts'
import { claraHubHarnessSchema, claraHubHarnessStateSchema } from './hub-status.ts'

export const claraHarnessOfflineAlertsRequestSchema = z
  .strictObject({ enabled: z.boolean() })
  .meta({ id: 'ClaraHarnessOfflineAlertsRequest' })

export type ClaraHarnessOfflineAlertsRequest = z.infer<
  typeof claraHarnessOfflineAlertsRequestSchema
>

export const claraHarnessTestResultSchema = z
  .object({
    ok: z.boolean(),
    code: z.string(),
    message: z.string().optional(),
    version: z.string().optional(),
    status: z.number().int().optional(),
    latencyMs: z.number(),
    checkedAt: z.string(),
  })
  .meta({ id: 'ClaraHarnessTestResult' })

export type ClaraHarnessTestResult = z.infer<typeof claraHarnessTestResultSchema>

export const claraHarnessMutationResponseSchema = z
  .object({
    harnesses: z.array(claraHubHarnessSchema),
    harness: claraHubHarnessStateSchema,
  })
  .meta({ id: 'ClaraHarnessMutationResponse' })

export type ClaraHarnessMutationResponse = z.infer<typeof claraHarnessMutationResponseSchema>

export const claraHarnessUpdateResultSchema = z
  .object({
    from: z.string(),
    to: z.string(),
  })
  .meta({ id: 'ClaraHarnessUpdateResult' })

export type ClaraHarnessUpdateResult = z.infer<typeof claraHarnessUpdateResultSchema>

/**
 * The device runner on the machine that runs one adapter, as that adapter
 * reports it. `unsupported` marks an adapter without the runner route;
 * `unavailable` covers an offline adapter or a failed read.
 */
export const claraHarnessRunnerStatusSchema = z
  .object({
    state: z.enum(['running', 'idle', 'stopped', 'unsupported', 'unavailable']),
    /** True while the adapter asks for a runner. */
    enabled: z.boolean(),
    auto: z.boolean().optional(),
    pid: z.number().int().optional(),
    /** Epoch milliseconds when the runner child started. */
    startedAt: z.number().optional(),
    workspaces: z.array(z.string()),
    consumers: z.number().int().optional(),
    owner: z.string().optional(),
    message: z.string().optional(),
  })
  .meta({ id: 'ClaraHarnessRunnerStatus' })

export type ClaraHarnessRunnerStatus = z.infer<typeof claraHarnessRunnerStatusSchema>

export const claraHarnessRunnerActionSchema = z.enum(['start', 'stop'])

export type ClaraHarnessRunnerAction = z.infer<typeof claraHarnessRunnerActionSchema>

/**
 * The full runner report of one adapter's machine. It is read on demand, apart
 * from the small status above, so an open panel does not keep pulling it.
 */
export const claraHarnessRunnerDetailsSchema = z
  .object({
    machine: z.string(),
    engine: claraRunnerEngineSchema,
    device: claraRunnerDeviceSchema,
    runners: z.array(claraRunnerSnapshotSchema),
  })
  .meta({ id: 'ClaraHarnessRunnerDetails' })

export type ClaraHarnessRunnerDetails = z.infer<typeof claraHarnessRunnerDetailsSchema>

export const claraHarnessRunnerWorkspaceRequestSchema = z
  .strictObject({ workspace: z.string().trim().min(1).max(4_096) })
  .meta({ id: 'ClaraHarnessRunnerWorkspaceRequest' })

export type ClaraHarnessRunnerWorkspaceRequest = z.infer<
  typeof claraHarnessRunnerWorkspaceRequestSchema
>
