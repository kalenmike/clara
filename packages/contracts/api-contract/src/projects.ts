import { z } from 'zod'
import { passthroughObject } from './schema.ts'
import { claraSpaceSchema } from './threads.ts'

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

/**
 * Result of removing one project. `history` counts the threads whose retained
 * history was erased, and those whose files the hub still has to finish.
 */
export const claraProjectDeleteResultSchema = passthroughObject({
  removed: z.literal(true),
  harnesses: z.array(claraSpaceHarnessResultSchema),
  history: passthroughObject({ cleared: z.number(), failed: z.number() }),
}).meta({ id: 'ClaraProjectDeleteResult' })

/** Result of moving one project, with its Cases, to another space. */
export const claraProjectMoveResultSchema = passthroughObject({
  /** The space the project is in now. */
  space: claraSpaceSchema,
  /** The project that holds everything now; a new ID when it was combined. */
  projectID: z.string(),
  /** The space already had this folder, so both projects became one. */
  merged: z.boolean(),
  /** How many Cases moved. */
  cases: z.number(),
}).meta({ id: 'ClaraProjectMoveResult' })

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
export type ClaraProjectDeleteResult = z.infer<typeof claraProjectDeleteResultSchema>
export type ClaraProjectMoveResult = z.infer<typeof claraProjectMoveResultSchema>
export type ClaraAvailableProject = z.infer<typeof claraAvailableProjectSchema>
