import { z } from 'zod'
import { passthroughObject } from './schema.ts'

/** One allowance window of a subscription plan, such as the weekly limit. */
export const claraPlanUsageWindowSchema = passthroughObject({
  id: z.string(),
  label: z.string(),
  /** Share of the window already used, 0-100. */
  usedPercent: z.number().min(0).max(100),
  /** Epoch milliseconds when the window resets. */
  resetsAt: z.number().optional(),
  /** True when the provider refuses requests until the window resets. */
  limited: z.boolean().optional(),
}).meta({ id: 'ClaraPlanUsageWindow' })

export const claraPlanUsageSchema = passthroughObject({
  /** The model provider this plan pays for; other providers do not draw on it. */
  providerID: z.string(),
  plan: z.string(),
  windows: z.array(claraPlanUsageWindowSchema),
}).meta({ id: 'ClaraPlanUsage' })

/** `data` is null when the harness account has no readable plan allowance. */
export const claraPlanUsageOutputSchema = passthroughObject({
  data: claraPlanUsageSchema.nullable(),
}).meta({ id: 'ClaraPlanUsageOutput' })

export type ClaraPlanUsageWindow = z.infer<typeof claraPlanUsageWindowSchema>
export type ClaraPlanUsage = z.infer<typeof claraPlanUsageSchema>
export type ClaraPlanUsageOutput = z.infer<typeof claraPlanUsageOutputSchema>
