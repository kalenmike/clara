import { z } from 'zod'
import { passthroughObject } from './schema.ts'
import { claraSpaceSchema } from './sessions.ts'

/**
 * One harness's answer to a space-level archive or delete request. Clara
 * always applies its own change; this records what the harness could do.
 */
export const claraSpaceHarnessResultSchema = passthroughObject({
  harnessID: z.string(),
  label: z.string(),
  kind: z.string(),
  ok: z.boolean(),
  code: z.string().optional(),
  message: z.string().optional(),
  affected: z.number().optional(),
}).meta({ id: 'ClaraSpaceHarnessResult' })

export const claraSpaceArchiveResultSchema = passthroughObject({
  space: claraSpaceSchema,
  harnesses: z.array(claraSpaceHarnessResultSchema),
}).meta({ id: 'ClaraSpaceArchiveResult' })

export const claraSpaceDeleteResultSchema = passthroughObject({
  removed: z.literal(true),
  harnesses: z.array(claraSpaceHarnessResultSchema),
}).meta({ id: 'ClaraSpaceDeleteResult' })

/** A harness project record that can be added as a location under a space. */
export const claraAvailableProjectSchema = passthroughObject({
  harnessID: z.string(),
  harnessLabel: z.string(),
  harnessKind: z.string(),
  harnessProjectID: z.string(),
  canonical: z.string(),
  name: z.string().optional(),
  vcs: z.string().optional(),
}).meta({ id: 'ClaraAvailableProject' })

export type ClaraSpaceHarnessResult = z.infer<typeof claraSpaceHarnessResultSchema>
export type ClaraSpaceArchiveResult = z.infer<typeof claraSpaceArchiveResultSchema>
export type ClaraSpaceDeleteResult = z.infer<typeof claraSpaceDeleteResultSchema>
export type ClaraAvailableProject = z.infer<typeof claraAvailableProjectSchema>
