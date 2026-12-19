import { z } from 'zod'
import { passthroughObject } from './schema.ts'
import { claraThreadSchema } from './threads.ts'

export const claraRunningToolKindSchema = z.enum(['command', 'tool']).meta({
  id: 'ClaraRunningToolKind',
})

export const claraRunningToolStatusSchema = z
  .enum(['starting', 'running', 'waiting'])
  .meta({ id: 'ClaraRunningToolStatus' })

/** One paired harness and whether its running-tool snapshot succeeded. */
export const claraRunningHarnessSchema = passthroughObject({
  harnessID: z.string(),
  kind: z.string(),
  label: z.string(),
  host: z.string().optional(),
  online: z.boolean(),
  ok: z.boolean(),
  createdAt: z.number(),
  code: z.string().optional(),
  message: z.string().optional(),
}).meta({ id: 'ClaraRunningHarness' })

/** One in-flight harness tool call, linked to the Thread that owns it. */
export const claraRunningToolSchema = passthroughObject({
  /** Tool call ID, unique within the Thread. */
  id: z.string(),
  harnessID: z.string(),
  thread: claraThreadSchema,
  name: z.string(),
  kind: claraRunningToolKindSchema,
  status: claraRunningToolStatusSchema,
  command: z.string().optional(),
  summary: z.string().optional(),
  startedAt: z.number(),
  updatedAt: z.number(),
}).meta({ id: 'ClaraRunningTool' })

export const claraRunningToolsResponseSchema = passthroughObject({
  data: z.array(claraRunningToolSchema),
  harnesses: z.array(claraRunningHarnessSchema),
}).meta({ id: 'ClaraRunningToolsResponse' })

export type ClaraRunningToolKind = z.infer<typeof claraRunningToolKindSchema>
export type ClaraRunningToolStatus = z.infer<typeof claraRunningToolStatusSchema>
export type ClaraRunningHarness = z.infer<typeof claraRunningHarnessSchema>
export type ClaraRunningTool = z.infer<typeof claraRunningToolSchema>
export type ClaraRunningToolsResponse = z.infer<typeof claraRunningToolsResponseSchema>
