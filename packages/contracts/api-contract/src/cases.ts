import { z } from 'zod'
import { passthroughObject } from './schema.ts'

/** Who authored a Case or one of its log entries. */
export const claraCaseActorKindSchema = z.enum(['human', 'agent']).meta({
  id: 'ClaraCaseActorKind',
})

/** A durable attribution capture. Agent identities may not exist after the run ends. */
export const claraCaseActorSchema = z
  .object({
    kind: claraCaseActorKindSchema,
    id: z.string(),
    name: z.string(),
  })
  .meta({ id: 'ClaraCaseActor' })

/** A Clara thread in a Space, identified through its owning harness. */
export const claraCaseThreadRefSchema = z
  .object({
    harnessID: z.string().min(1),
    threadID: z.string().min(1),
  })
  .meta({ id: 'ClaraCaseThreadRef' })

/** Which Cases list to read: open Cases by default, or the archive. */
export const claraCaseViewSchema = z.enum(['open', 'archived']).meta({
  id: 'ClaraCaseView',
})

/** The list row and header record for one Case. */
export const claraCaseSummarySchema = passthroughObject({
  id: z.string(),
  spaceID: z.string(),
  name: z.string(),
  description: z.string(),
  createdBy: claraCaseActorSchema,
  createdAt: z.number(),
  updatedAt: z.number(),
  archivedAt: z.number().optional(),
  explicitThreadCount: z.number(),
  threadCount: z.number(),
  logCount: z.number(),
}).meta({ id: 'ClaraCaseSummary' })

/** One thread included in a Case, either explicitly or through an ancestor. */
export const claraCaseThreadSchema = passthroughObject({
  harnessID: z.string(),
  threadID: z.string(),
  spaceID: z.string(),
  projectID: z.string().optional(),
  title: z.string(),
  agent: z.string().optional(),
  archived: z.boolean().optional(),
  updatedAt: z.number().optional(),
  /** The user linked this thread directly. */
  explicit: z.boolean(),
  /** The nearest explicitly linked ancestor that also includes this thread. */
  inheritedFrom: claraCaseThreadRefSchema.optional(),
}).meta({ id: 'ClaraCaseThread' })

/** The source thread recorded on an agent-authored log entry. */
export const claraCaseSourceThreadSchema = z
  .object({
    harnessID: z.string(),
    threadID: z.string(),
    title: z.string().optional(),
    archived: z.boolean().optional(),
  })
  .meta({ id: 'ClaraCaseSourceThread' })

/** One user- or agent-authored note in a Case. */
export const claraCaseLogSchema = passthroughObject({
  id: z.string(),
  caseID: z.string(),
  body: z.string(),
  category: z.string(),
  createdBy: claraCaseActorSchema,
  sourceThread: claraCaseSourceThreadSchema.optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
}).meta({ id: 'ClaraCaseLog' })

/** A Case with its included threads and log entries. */
export const claraCaseDetailSchema = passthroughObject({
  case: claraCaseSummarySchema,
  threads: z.array(claraCaseThreadSchema),
  logs: z.array(claraCaseLogSchema),
}).meta({ id: 'ClaraCaseDetail' })

export const claraCasesResponseSchema = passthroughObject({
  data: z.array(claraCaseSummarySchema),
}).meta({ id: 'ClaraCasesResponse' })

/** Query filters for the Cases list. */
export const claraCaseListQuerySchema = z
  .object({
    space: z.string().min(1).optional(),
    view: claraCaseViewSchema.optional(),
    /** Limit to Cases that include this thread; pair both fields. */
    harnessID: z.string().min(1).optional(),
    threadID: z.string().min(1).optional(),
    limit: z.number().optional(),
  })
  .meta({ id: 'ClaraCaseListQuery' })

export const claraCaseCreateBodySchema = z
  .object({
    spaceID: z.string().min(1),
    name: z.string().trim().min(1).max(200),
    description: z.string().max(10_000).optional(),
    threads: z.array(claraCaseThreadRefSchema).max(100).optional(),
  })
  .meta({ id: 'ClaraCaseCreateBody' })

export const claraCaseUpdateBodySchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(10_000).optional(),
  })
  .refine((value) => value.name !== undefined || value.description !== undefined, {
    message: 'Provide a name or description',
  })
  .meta({ id: 'ClaraCaseUpdateBody' })

export const claraCaseThreadsBodySchema = z
  .object({
    threads: z.array(claraCaseThreadRefSchema).min(1).max(100),
  })
  .meta({ id: 'ClaraCaseThreadsBody' })

export const claraCaseLogCreateBodySchema = z
  .object({
    category: z.string().trim().min(1).max(60),
    body: z.string().trim().min(1).max(50_000),
  })
  .meta({ id: 'ClaraCaseLogCreateBody' })

export const claraCaseLogUpdateBodySchema = z
  .object({
    category: z.string().trim().min(1).max(60).optional(),
    body: z.string().trim().min(1).max(50_000).optional(),
  })
  .refine((value) => value.category !== undefined || value.body !== undefined, {
    message: 'Provide a category or body',
  })
  .meta({ id: 'ClaraCaseLogUpdateBody' })

export type ClaraCaseActorKind = z.infer<typeof claraCaseActorKindSchema>
export type ClaraCaseActor = z.infer<typeof claraCaseActorSchema>
export type ClaraCaseThreadRef = z.infer<typeof claraCaseThreadRefSchema>
export type ClaraCaseView = z.infer<typeof claraCaseViewSchema>
export type ClaraCaseSummary = z.infer<typeof claraCaseSummarySchema>
export type ClaraCaseThread = z.infer<typeof claraCaseThreadSchema>
export type ClaraCaseSourceThread = z.infer<typeof claraCaseSourceThreadSchema>
export type ClaraCaseLog = z.infer<typeof claraCaseLogSchema>
export type ClaraCaseDetail = z.infer<typeof claraCaseDetailSchema>
export type ClaraCasesResponse = z.infer<typeof claraCasesResponseSchema>
export type ClaraCaseListQuery = z.infer<typeof claraCaseListQuerySchema>
export type ClaraCaseCreateBody = z.infer<typeof claraCaseCreateBodySchema>
export type ClaraCaseUpdateBody = z.infer<typeof claraCaseUpdateBodySchema>
export type ClaraCaseThreadsBody = z.infer<typeof claraCaseThreadsBodySchema>
export type ClaraCaseLogCreateBody = z.infer<typeof claraCaseLogCreateBodySchema>
export type ClaraCaseLogUpdateBody = z.infer<typeof claraCaseLogUpdateBodySchema>
