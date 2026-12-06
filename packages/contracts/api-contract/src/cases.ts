import { z } from 'zod'
import { claraPlanTodoSchema } from './plan.ts'
import { passthroughObject } from './schema.ts'

/** Hub-owned Case lifecycle. A draft becomes active on the primary thread's work trigger. */
export const claraCaseStatusSchema = z
  .enum(['draft', 'active', 'closed'])
  .meta({ id: 'ClaraCaseStatus' })

/** Where the primary thread is in the Case update lifecycle. */
export const claraCaseStageSchema = z
  .enum(['created', 'tracking', 'summarizing', 'closed'])
  .meta({ id: 'ClaraCaseStage' })

/** A summary revision kind: what the work is, where it stands, or how it ended. */
export const claraCaseRevisionKindSchema = z
  .enum(['intent', 'current', 'outcome'])
  .meta({ id: 'ClaraCaseRevisionKind' })

/** How a linked thread relates to the Case's primary thread. */
export const claraCaseRoleSchema = z
  .enum(['root', 'subthread', 'related'])
  .meta({ id: 'ClaraCaseRole' })

/**
 * Plan completion for a Case or one linked thread. `rate` is a 0–1 fraction and
 * is omitted when there is no plan; clients render that as "No plan", never 0%.
 */
export const claraCaseCompletionSchema = passthroughObject({
  completed: z.number(),
  total: z.number(),
  rate: z.number().optional(),
}).meta({ id: 'ClaraCaseCompletion' })

/** The list row and header record for one Case. */
export const claraCaseSummarySchema = passthroughObject({
  id: z.string(),
  /** The primary thread; the Case follows its lifecycle. Absent on a manual draft. */
  threadID: z.string().optional(),
  harnessID: z.string().optional(),
  spaceID: z.string().optional(),
  projectID: z.string().optional(),
  title: z.string(),
  status: claraCaseStatusSchema,
  stage: claraCaseStageSchema,
  summary: z.string().optional(),
  summaryError: z.string().optional(),
  intentSummary: z.string().optional(),
  outcomeSummary: z.string().optional(),
  completion: claraCaseCompletionSchema,
  subthreadCount: z.number(),
  createdAt: z.number(),
  updatedAt: z.number(),
  closedAt: z.number().optional(),
}).meta({ id: 'ClaraCaseSummary' })

/** One linked thread card, with its own plan when the hub could read it. */
export const claraCaseThreadSchema = passthroughObject({
  harnessID: z.string(),
  threadID: z.string(),
  role: claraCaseRoleSchema,
  title: z.string(),
  agent: z.string().optional(),
  /** The harness's current thread state label, when the hub knows it. */
  status: z.string().optional(),
  completion: claraCaseCompletionSchema,
  todos: z.array(claraPlanTodoSchema).optional(),
  todosUnavailable: z.boolean().optional(),
  archived: z.boolean().optional(),
  updatedAt: z.number().optional(),
}).meta({ id: 'ClaraCaseThread' })

/** One stored, validated summary revision and the model/run that produced it. */
export const claraCaseRevisionSchema = passthroughObject({
  id: z.string(),
  kind: claraCaseRevisionKindSchema,
  schemaVersion: z.number(),
  summary: z.string(),
  intent: z.string().optional(),
  outcome: z.string().optional(),
  comparison: z.string().optional(),
  scope: z.array(z.string()).optional(),
  nonGoals: z.array(z.string()).optional(),
  completed: z.array(z.string()).optional(),
  incomplete: z.array(z.string()).optional(),
  model: z.string().optional(),
  provider: z.string().optional(),
  runID: z.string().optional(),
  /** Hub-defined progress state for the stored revision. */
  state: z.string(),
  error: z.string().optional(),
  createdAt: z.number(),
}).meta({ id: 'ClaraCaseRevision' })

/** One retryable lifecycle step such as close, reopen, or summary. */
export const claraCaseStepSchema = passthroughObject({
  step: z.string(),
  status: z.string(),
  error: z.string().optional(),
  startedAt: z.number().optional(),
  finishedAt: z.number().optional(),
}).meta({ id: 'ClaraCaseStep' })

/** A Case with its summary timeline, notes, linked threads, and lifecycle steps. */
export const claraCaseDetailSchema = passthroughObject({
  case: claraCaseSummarySchema,
  request: z.string(),
  notes: z.string(),
  revisions: z.array(claraCaseRevisionSchema),
  threads: z.array(claraCaseThreadSchema),
  steps: z.array(claraCaseStepSchema),
}).meta({ id: 'ClaraCaseDetail' })

export const claraCasesResponseSchema = passthroughObject({
  data: z.array(claraCaseSummarySchema),
}).meta({ id: 'ClaraCasesResponse' })

/** Query filters for the Cases list; the hub defaults to active Cases. */
export const claraCaseListQuerySchema = z
  .object({
    space: z.string().optional(),
    status: claraCaseStatusSchema.optional(),
    limit: z.number().optional(),
  })
  .meta({ id: 'ClaraCaseListQuery' })

export const claraCaseCreateBodySchema = z
  .object({
    title: z.string().optional(),
    notes: z.string().optional(),
    spaceID: z.string().min(1),
    projectID: z.string().min(1),
  })
  .meta({ id: 'ClaraCaseCreateBody' })

export const claraCaseNotesBodySchema = z
  .object({
    notes: z.string(),
  })
  .meta({ id: 'ClaraCaseNotesBody' })

export const claraCasePlanRefreshBodySchema = z
  .object({
    threadID: z.string().optional(),
  })
  .meta({ id: 'ClaraCasePlanRefreshBody' })

export const claraCasePlanRequestBodySchema = z
  .object({
    threadID: z.string(),
    instruction: z.string().optional(),
  })
  .meta({ id: 'ClaraCasePlanRequestBody' })

export const claraCaseRetryBodySchema = z
  .object({
    step: z.string(),
  })
  .meta({ id: 'ClaraCaseRetryBody' })

export type ClaraCaseStatus = z.infer<typeof claraCaseStatusSchema>
export type ClaraCaseStage = z.infer<typeof claraCaseStageSchema>
export type ClaraCaseRevisionKind = z.infer<typeof claraCaseRevisionKindSchema>
export type ClaraCaseRole = z.infer<typeof claraCaseRoleSchema>
export type ClaraCaseCompletion = z.infer<typeof claraCaseCompletionSchema>
export type ClaraCaseSummary = z.infer<typeof claraCaseSummarySchema>
export type ClaraCaseThread = z.infer<typeof claraCaseThreadSchema>
export type ClaraCaseRevision = z.infer<typeof claraCaseRevisionSchema>
export type ClaraCaseStep = z.infer<typeof claraCaseStepSchema>
export type ClaraCaseDetail = z.infer<typeof claraCaseDetailSchema>
export type ClaraCasesResponse = z.infer<typeof claraCasesResponseSchema>
export type ClaraCaseListQuery = z.infer<typeof claraCaseListQuerySchema>
export type ClaraCaseCreateBody = z.infer<typeof claraCaseCreateBodySchema>
export type ClaraCaseNotesBody = z.infer<typeof claraCaseNotesBodySchema>
export type ClaraCasePlanRefreshBody = z.infer<typeof claraCasePlanRefreshBodySchema>
export type ClaraCasePlanRequestBody = z.infer<typeof claraCasePlanRequestBodySchema>
export type ClaraCaseRetryBody = z.infer<typeof claraCaseRetryBodySchema>
