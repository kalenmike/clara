import { z } from 'zod'

export const claraThreadMonitorStateSchema = z
  .enum(['running', 'awaiting-input', 'idle'])
  .meta({ id: 'ClaraThreadMonitorState' })

export const claraThreadMonitorThreadSchema = z
  .object({
    id: z.string(),
    harnessID: z.string(),
    harnessLabel: z.string(),
    harnessKind: z.string(),
    title: z.string().optional(),
    agent: z.string().optional(),
    model: z.string().optional(),
    directory: z.string(),
    spaceID: z.string().optional(),
    projectID: z.string().optional(),
    parentID: z.string().optional(),
    state: claraThreadMonitorStateSchema,
    archived: z.boolean(),
    snoozed: z.boolean(),
    automation: z.boolean(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .meta({ id: 'ClaraThreadMonitorThread' })

export type ClaraThreadMonitorThread = z.infer<typeof claraThreadMonitorThreadSchema>

export const claraThreadMonitorHarnessSchema = z
  .object({
    harnessID: z.string(),
    label: z.string(),
    kind: z.string(),
    online: z.boolean(),
    ok: z.boolean(),
    code: z.string().optional(),
    message: z.string().optional(),
    threadCount: z.number(),
    runningCount: z.number(),
  })
  .meta({ id: 'ClaraThreadMonitorHarness' })

export type ClaraThreadMonitorHarness = z.infer<typeof claraThreadMonitorHarnessSchema>

export const claraThreadMonitorResponseSchema = z
  .object({
    generatedAt: z.string(),
    threads: z.array(claraThreadMonitorThreadSchema),
    harnesses: z.array(claraThreadMonitorHarnessSchema),
    truncated: z.boolean(),
  })
  .meta({ id: 'ClaraThreadMonitorResponse' })

export type ClaraThreadMonitorResponse = z.infer<typeof claraThreadMonitorResponseSchema>

export const claraThreadMonitorQuerySchema = z
  .object({
    harnessID: z.string().trim().min(1).max(128).optional(),
    running: z.boolean().optional(),
    archived: z.boolean().optional(),
    q: z.string().trim().max(200).optional(),
    limit: z.number().int().min(1).max(500).optional(),
  })
  .meta({ id: 'ClaraThreadMonitorQuery' })

export type ClaraThreadMonitorQuery = z.infer<typeof claraThreadMonitorQuerySchema>
