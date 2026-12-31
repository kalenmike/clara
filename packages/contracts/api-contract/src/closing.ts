import { z } from 'zod'
import { claraBackgroundWorkKindSchema } from './background.ts'
import { passthroughObject } from './schema.ts'

/** A running thread that a closing client may stop. */
export const claraClosingThreadSchema = passthroughObject({
  threadID: z.string(),
  harnessID: z.string(),
  /** The public ID of the top-level ancestor running this work. */
  rootThreadID: z.string(),
  /** The public parent thread when this is a delegated subthread. */
  parentID: z.string().optional(),
  title: z.string().optional(),
}).meta({ id: 'ClaraClosingThread' })

/** One piece of background work that a closing client may stop. */
export const claraClosingBackgroundSchema = passthroughObject({
  /** The public ID of the thread that owns the work. */
  threadID: z.string(),
  harnessID: z.string(),
  workID: z.string(),
  kind: claraBackgroundWorkKindSchema,
  name: z.string(),
  command: z.string().optional(),
  description: z.string().optional(),
  summary: z.string().optional(),
  stoppable: z.boolean(),
}).meta({ id: 'ClaraClosingBackground' })

/** Everything a closing client can still stop across online harnesses. */
export const claraClosingWorkSchema = passthroughObject({
  threads: z.array(claraClosingThreadSchema),
  background: z.array(claraClosingBackgroundSchema),
}).meta({ id: 'ClaraClosingWork' })

/** Stop a subset of the closing work that still exists. */
export const claraClosingStopRequestSchema = passthroughObject({
  threads: z.array(z.string()).optional(),
  background: z
    .array(
      passthroughObject({
        threadID: z.string(),
        workID: z.string(),
      })
    )
    .optional(),
}).meta({ id: 'ClaraClosingStopRequest' })

export type ClaraClosingThread = z.infer<typeof claraClosingThreadSchema>
export type ClaraClosingBackground = z.infer<typeof claraClosingBackgroundSchema>
export type ClaraClosingWork = z.infer<typeof claraClosingWorkSchema>
export type ClaraClosingStopRequest = z.infer<typeof claraClosingStopRequestSchema>
