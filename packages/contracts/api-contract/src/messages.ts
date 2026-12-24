import { z } from 'zod'
import { claraJsonValueSchema } from './json.ts'
import { claraModelRefSchema, claraTokenUsageSchema } from './models.ts'
import {
  claraPromptAgentAttachmentSchema,
  claraPromptFileAttachmentSchema,
  claraPromptSkillAttachmentSchema,
} from './prompt.ts'
import { passthroughObject } from './schema.ts'
import { claraLocationRefSchema } from './server.ts'

export const claraToolTextContentSchema = passthroughObject({
  type: z.literal('text'),
  text: z.string(),
}).meta({ id: 'ClaraToolTextContent' })

export const claraToolFileContentSchema = passthroughObject({
  type: z.literal('file'),
  uri: z.string(),
  mime: z.string(),
  name: z.string().nullish(),
}).meta({ id: 'ClaraToolFileContent' })

export const claraToolContentSchema = z
  .discriminatedUnion('type', [claraToolTextContentSchema, claraToolFileContentSchema])
  .meta({ id: 'ClaraToolContent' })

export const claraToolContentTupleSchema = z
  .tuple([claraToolContentSchema])
  .rest(claraToolContentSchema)

export const claraThreadErrorSchema = passthroughObject({
  type: z.string(),
  message: z.string(),
  status: z.number().optional(),
  response: passthroughObject({
    body: z.string(),
  }).optional(),
}).meta({ id: 'ClaraThreadError' })

/**
 * Who sent a message that the harness stores as input. Absent on a user message
 * means the person sent it.
 */
export const claraMessageOriginSchema = passthroughObject({
  kind: z.enum(['user', 'agent', 'harness', 'automation']),
  /** Sender or source name, such as a peer agent or an extension. */
  label: z.string().optional(),
}).meta({ id: 'ClaraMessageOrigin' })

const messageBaseShape = {
  id: z.string(),
  metadata: z.record(z.string(), claraJsonValueSchema).optional(),
  /** True when a history `view=all` page returns a record outside the current view. */
  superseded: z.boolean().optional(),
}

const createdTimeSchema = passthroughObject({
  created: z.number(),
})

export const claraThreadMessageAgentSelectedSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  type: z.literal('agent-switched'),
  agent: z.string(),
  previous: z.string().optional(),
}).meta({ id: 'ClaraThreadMessageAgentSelected' })

export const claraThreadMessageModelSelectedSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  type: z.literal('model-switched'),
  model: claraModelRefSchema,
  previous: claraModelRefSchema.optional(),
}).meta({ id: 'ClaraThreadMessageModelSelected' })

export const claraThreadMessageLocationSwitchedSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  type: z.literal('location-switched'),
  projectID: z.string().optional(),
  subpath: z.string().optional(),
  location: claraLocationRefSchema,
  previous: passthroughObject({
    location: claraLocationRefSchema,
    projectID: z.string().optional(),
    subpath: z.string().optional(),
  }).nullish(),
}).meta({ id: 'ClaraThreadMessageLocationSwitched' })

export const claraThreadMessageUserSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  text: z.string(),
  origin: claraMessageOriginSchema.optional(),
  files: z.array(claraPromptFileAttachmentSchema).optional(),
  agents: z.array(claraPromptAgentAttachmentSchema).optional(),
  skills: z.array(claraPromptSkillAttachmentSchema).optional(),
  type: z.literal('user'),
}).meta({ id: 'ClaraThreadMessageUser' })

export const claraThreadMessageSyntheticSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  text: z.string(),
  description: z.string().optional(),
  origin: claraMessageOriginSchema.optional(),
  type: z.literal('synthetic'),
}).meta({ id: 'ClaraThreadMessageSynthetic' })

export const claraThreadMessageSystemSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  type: z.literal('system'),
  text: z.string(),
  description: z.string().optional(),
}).meta({ id: 'ClaraThreadMessageSystem' })

export const claraThreadMessageSkillSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  type: z.literal('skill'),
  skill: z.string(),
  name: z.string(),
  text: z.string(),
}).meta({ id: 'ClaraThreadMessageSkill' })

export const claraThreadMessageShellSchema = passthroughObject({
  ...messageBaseShape,
  time: passthroughObject({
    created: z.number(),
    completed: z.number().optional(),
  }),
  type: z.literal('shell'),
  shellID: z.string(),
  command: z.string(),
  status: z.enum(['running', 'exited', 'timeout', 'killed']),
  exit: z
    .union([z.number(), z.literal('Infinity'), z.literal('-Infinity'), z.literal('NaN')])
    .optional(),
  output: passthroughObject({
    output: z.string(),
    cursor: z.number(),
    size: z.number(),
    truncated: z.boolean(),
  }).optional(),
}).meta({ id: 'ClaraThreadMessageShell' })

export const claraThreadMessageAssistantTextSchema = passthroughObject({
  type: z.literal('text'),
  text: z.string(),
  native: z.record(z.string(), claraJsonValueSchema).optional(),
}).meta({ id: 'ClaraThreadMessageAssistantText' })

export const claraThreadMessageAssistantReasoningSchema = passthroughObject({
  type: z.literal('reasoning'),
  text: z.string(),
  native: z.record(z.string(), claraJsonValueSchema).optional(),
  time: passthroughObject({
    created: z.number(),
    completed: z.number().optional(),
  }).optional(),
}).meta({ id: 'ClaraThreadMessageAssistantReasoning' })

export const claraThreadMessageToolStateSchema = z
  .discriminatedUnion('status', [
    passthroughObject({
      status: z.literal('streaming'),
      input: z.string(),
    }),
    passthroughObject({
      status: z.literal('running'),
      input: z.record(z.string(), claraJsonValueSchema),
      metadata: z.record(z.string(), claraJsonValueSchema),
    }),
    passthroughObject({
      status: z.literal('completed'),
      input: z.record(z.string(), claraJsonValueSchema),
      content: claraToolContentTupleSchema,
      metadata: z.record(z.string(), claraJsonValueSchema).optional(),
    }),
    passthroughObject({
      status: z.literal('error'),
      input: z.record(z.string(), claraJsonValueSchema),
      error: claraThreadErrorSchema,
      content: claraToolContentTupleSchema.optional(),
      metadata: z.record(z.string(), claraJsonValueSchema).optional(),
    }),
  ])
  .meta({ id: 'ClaraThreadMessageToolState' })

export const claraThreadMessageAssistantToolSchema = passthroughObject({
  type: z.literal('tool'),
  id: z.string(),
  name: z.string(),
  executed: z.boolean().optional(),
  native: z.record(z.string(), claraJsonValueSchema).optional(),
  state: claraThreadMessageToolStateSchema,
  time: passthroughObject({
    created: z.number(),
    ran: z.number().optional(),
    completed: z.number().optional(),
  }),
}).meta({ id: 'ClaraThreadMessageAssistantTool' })

export const claraThreadMessageAssistantContentSchema = z
  .discriminatedUnion('type', [
    claraThreadMessageAssistantTextSchema,
    claraThreadMessageAssistantReasoningSchema,
    claraThreadMessageAssistantToolSchema,
  ])
  .meta({ id: 'ClaraThreadMessageAssistantContent' })

export const claraThreadMessageAssistantRetrySchema = passthroughObject({
  attempt: z.number(),
  at: z.number(),
  error: claraThreadErrorSchema,
}).meta({ id: 'ClaraThreadMessageAssistantRetry' })

export const claraThreadMessageAssistantSchema = passthroughObject({
  ...messageBaseShape,
  time: passthroughObject({
    created: z.number(),
    streamed: z.number().optional(),
    completed: z.number().optional(),
  }),
  type: z.literal('assistant'),
  agent: z.string(),
  model: claraModelRefSchema,
  content: z.array(claraThreadMessageAssistantContentSchema),
  snapshot: passthroughObject({
    start: z.string().optional(),
    end: z.string().optional(),
    files: z.array(z.string()).optional(),
  }).optional(),
  finish: z.enum(['stop', 'length', 'tool-calls', 'content-filter', 'error', 'unknown']).optional(),
  rawFinish: z.string().optional(),
  native: z.record(z.string(), claraJsonValueSchema).optional(),
  cost: z.number().optional(),
  tokens: claraTokenUsageSchema.optional(),
  error: claraThreadErrorSchema.optional(),
  retry: claraThreadMessageAssistantRetrySchema.optional(),
}).meta({ id: 'ClaraThreadMessageAssistant' })

export const claraThreadMessageCompactionRunningSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  type: z.literal('compaction'),
  status: z.literal('running'),
  reason: z.enum(['auto', 'manual']),
  summary: z.string(),
}).meta({ id: 'ClaraThreadMessageCompactionRunning' })

export const claraThreadMessageCompactionCompletedSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  type: z.literal('compaction'),
  status: z.literal('completed'),
  reason: z.enum(['auto', 'manual']),
  model: claraModelRefSchema.optional(),
  native: z.record(z.string(), claraJsonValueSchema).optional(),
  summary: z.string(),
  cost: z.number().optional(),
  tokens: claraTokenUsageSchema.optional(),
}).meta({ id: 'ClaraThreadMessageCompactionCompleted' })

export const claraThreadMessageCompactionFailedSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  type: z.literal('compaction'),
  status: z.literal('failed'),
  reason: z.enum(['auto', 'manual']),
  error: claraThreadErrorSchema,
  cost: z.number().optional(),
  tokens: claraTokenUsageSchema.optional(),
}).meta({ id: 'ClaraThreadMessageCompactionFailed' })

export const claraThreadMessageCompactionSchema = z
  .union([
    claraThreadMessageCompactionRunningSchema,
    claraThreadMessageCompactionCompletedSchema,
    claraThreadMessageCompactionFailedSchema,
  ])
  .meta({ id: 'ClaraThreadMessageCompaction' })

export const claraThreadMessageIdleSchema = passthroughObject({
  ...messageBaseShape,
  time: createdTimeSchema,
  type: z.literal('idle'),
  outcome: z.enum(['succeeded', 'failed', 'interrupted']),
  error: claraThreadErrorSchema.optional(),
}).meta({ id: 'ClaraThreadMessageIdle' })

export const claraThreadMessageSchema = z
  .union([
    claraThreadMessageAgentSelectedSchema,
    claraThreadMessageModelSelectedSchema,
    claraThreadMessageLocationSwitchedSchema,
    claraThreadMessageUserSchema,
    claraThreadMessageSyntheticSchema,
    claraThreadMessageSystemSchema,
    claraThreadMessageSkillSchema,
    claraThreadMessageShellSchema,
    claraThreadMessageAssistantSchema,
    claraThreadMessageCompactionSchema,
    claraThreadMessageIdleSchema,
  ])
  .meta({ id: 'ClaraThreadMessage' })

export const claraThreadMessageListSchema = z.array(claraThreadMessageSchema)

/** Capture state for a message page served from the hub transcript log. */
export const claraThreadMessagesHistoryStatusSchema = z
  .enum(['pending', 'ready', 'incomplete'])
  .meta({ id: 'ClaraThreadMessagesHistoryStatus' })

export const claraThreadMessagesHistorySchema = passthroughObject({
  source: z.literal('log'),
  status: claraThreadMessagesHistoryStatusSchema,
  lastCaptureAt: z.number().optional(),
  lastError: z.string().optional(),
  gap: z.string().optional(),
}).meta({ id: 'ClaraThreadMessagesHistory' })

export const claraThreadMessagesResponseSchema = passthroughObject({
  data: z.array(claraThreadMessageSchema),
  cursor: passthroughObject({
    previous: z.string().nullish(),
    next: z.string().nullish(),
  }),
  /** Present when the hub served the page from its retained transcript log. */
  history: claraThreadMessagesHistorySchema.optional(),
}).meta({ id: 'ClaraThreadMessagesResponse' })

export type ClaraToolTextContent = z.infer<typeof claraToolTextContentSchema>
export type ClaraToolFileContent = z.infer<typeof claraToolFileContentSchema>
export type ClaraToolContent = z.infer<typeof claraToolContentSchema>
export type ClaraThreadError = z.infer<typeof claraThreadErrorSchema>
export type ClaraThreadMessageAgentSelected = z.infer<typeof claraThreadMessageAgentSelectedSchema>
export type ClaraThreadMessageModelSelected = z.infer<typeof claraThreadMessageModelSelectedSchema>
export type ClaraThreadMessageLocationSwitched = z.infer<
  typeof claraThreadMessageLocationSwitchedSchema
>
export type ClaraMessageOrigin = z.infer<typeof claraMessageOriginSchema>
export type ClaraThreadMessageUser = z.infer<typeof claraThreadMessageUserSchema>
export type ClaraThreadMessageSynthetic = z.infer<typeof claraThreadMessageSyntheticSchema>
export type ClaraThreadMessageSystem = z.infer<typeof claraThreadMessageSystemSchema>
export type ClaraThreadMessageSkill = z.infer<typeof claraThreadMessageSkillSchema>
export type ClaraThreadMessageShell = z.infer<typeof claraThreadMessageShellSchema>
export type ClaraThreadMessageAssistantText = z.infer<typeof claraThreadMessageAssistantTextSchema>
export type ClaraThreadMessageAssistantReasoning = z.infer<
  typeof claraThreadMessageAssistantReasoningSchema
>
export type ClaraThreadMessageToolState = z.infer<typeof claraThreadMessageToolStateSchema>
export type ClaraThreadMessageAssistantTool = z.infer<typeof claraThreadMessageAssistantToolSchema>
export type ClaraThreadMessageAssistantContent = z.infer<
  typeof claraThreadMessageAssistantContentSchema
>
export type ClaraThreadMessageAssistantRetry = z.infer<
  typeof claraThreadMessageAssistantRetrySchema
>
export type ClaraThreadMessageAssistant = z.infer<typeof claraThreadMessageAssistantSchema>
export type ClaraThreadMessageCompaction = z.infer<typeof claraThreadMessageCompactionSchema>
export type ClaraThreadMessageIdle = z.infer<typeof claraThreadMessageIdleSchema>
export type ClaraThreadMessage = z.infer<typeof claraThreadMessageSchema>
export type ClaraThreadMessageType = ClaraThreadMessage['type']
export type ClaraThreadMessagesHistoryStatus = z.infer<
  typeof claraThreadMessagesHistoryStatusSchema
>
export type ClaraThreadMessagesHistory = z.infer<typeof claraThreadMessagesHistorySchema>
export type ClaraThreadMessagesResponse = z.infer<typeof claraThreadMessagesResponseSchema>
