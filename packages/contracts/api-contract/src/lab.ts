import { z } from 'zod'
import { passthroughObject } from './schema.ts'

/** The health payload the Clara Lab service reports at `/api/health`. */
export const labHealthSchema = passthroughObject({
  ok: z.boolean(),
  service: z.string().optional(),
  version: z.string().optional(),
  host: z.string().optional(),
  pid: z.number().int().nonnegative().optional(),
  port: z.number().int().min(1).max(65_535).optional(),
  root: z.string().optional(),
  startedAt: z.string().optional(),
  workspace: z.string().optional(),
  engineWorkspace: z.string().optional(),
  engine: z.string().optional(),
  connected: z.boolean().optional(),
  tokenPresent: z.boolean().optional(),
  lastError: z.string().optional(),
}).meta({ id: 'LabHealth' })

const labServiceStateSchema = z.enum([
  'running',
  'stopped',
  'disabled',
  'unreachable',
  'unauthorized',
  'error',
])

export const labServiceStatusSchema = z
  .object({
    state: labServiceStateSchema,
    error: z.string().optional(),
    health: labHealthSchema.optional(),
    controllable: z.boolean(),
  })
  .meta({ id: 'LabServiceStatus' })

export type LabHealth = z.infer<typeof labHealthSchema>
export type LabServiceStatus = z.infer<typeof labServiceStatusSchema>
