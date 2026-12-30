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

/** One open reminder to tell the owner when an exhausted limit is usable again. */
export const claraUsageReminderSchema = z
  .object({
    id: z.string(),
    harnessID: z.string(),
    providerID: z.string(),
    plan: z.string(),
    windowID: z.string(),
    windowLabel: z.string(),
    /** Epoch milliseconds when the hub should next check the limit. */
    resetsAt: z.number(),
    createdAt: z.number(),
  })
  .meta({ id: 'ClaraUsageReminder' })

/** The hub reads the limit itself; clients never supply a reset time. */
export const claraUsageReminderCreateSchema = z
  .strictObject({
    harnessID: z.string().min(1),
    directory: z.string().optional(),
    providerID: z.string().min(1),
    plan: z.string().min(1),
    windowID: z.string().min(1),
  })
  .meta({ id: 'ClaraUsageReminderCreate' })

export const claraUsageReminderListOutputSchema = z
  .object({ reminders: z.array(claraUsageReminderSchema) })
  .meta({ id: 'ClaraUsageReminderListOutput' })

export const claraUsageReminderOutputSchema = z
  .object({ reminder: claraUsageReminderSchema })
  .meta({ id: 'ClaraUsageReminderOutput' })

export const claraUsageReminderCancelOutputSchema = z
  .object({ ok: z.literal(true) })
  .meta({ id: 'ClaraUsageReminderCancelOutput' })

export type ClaraPlanUsageWindow = z.infer<typeof claraPlanUsageWindowSchema>
export type ClaraPlanUsage = z.infer<typeof claraPlanUsageSchema>
export type ClaraPlanUsageOutput = z.infer<typeof claraPlanUsageOutputSchema>
export type ClaraUsageReminder = z.infer<typeof claraUsageReminderSchema>
export type ClaraUsageReminderCreate = z.infer<typeof claraUsageReminderCreateSchema>
export type ClaraUsageReminderListOutput = z.infer<typeof claraUsageReminderListOutputSchema>
export type ClaraUsageReminderOutput = z.infer<typeof claraUsageReminderOutputSchema>
export type ClaraUsageReminderCancelOutput = z.infer<typeof claraUsageReminderCancelOutputSchema>
