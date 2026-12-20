import { z } from 'zod'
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
