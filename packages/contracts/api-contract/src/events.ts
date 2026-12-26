import { z } from 'zod'
import { claraBackgroundWorkSchema } from './background.ts'
import { claraFormSchema, claraFormValueSchema } from './forms.ts'
import { claraJsonValueSchema } from './json.ts'
import { claraThreadErrorSchema, claraToolContentTupleSchema } from './messages.ts'
import { claraModelRefSchema, claraTokenUsageSchema } from './models.ts'
import { claraPermissionRequestSchema, claraPermissionRuleSchema } from './permissions.ts'
import { passthroughObject } from './schema.ts'
import { claraLocationRefSchema } from './server.ts'
import {
  claraSpaceSchema,
  claraThreadForkBoundarySchema,
  claraThreadContextUsageSchema,
  claraThreadInboxDeliverySchema,
  claraThreadInboxInfoSchema,
  claraThreadInboxItemSchema,
  claraThreadMetadataSchema,
  claraThreadModeSchema,
  claraThreadRevertSchema,
  claraThreadStatusSchema,
} from './threads.ts'

export const claraShellInfoSchema = passthroughObject({
  id: z.string(),
  status: z.enum(['running', 'exited', 'timeout', 'killed']),
  command: z.string(),
  cwd: z.string(),
  shell: z.string(),
  file: z.string(),
  pid: z.number().optional(),
  exit: z
    .union([z.number(), z.literal('Infinity'), z.literal('-Infinity'), z.literal('NaN')])
    .optional(),
  signal: z.string().optional(),
  metadata: z.record(z.string(), claraJsonValueSchema),
  time: passthroughObject({
    started: z.number(),
    completed: z.number().optional(),
  }),
}).meta({ id: 'ClaraShellInfo' })

const eventBaseShape = {
  id: z.string(),
  created: z.number(),
  metadata: z.record(z.string(), claraJsonValueSchema).optional(),
  durable: passthroughObject({
    aggregateID: z.string(),
    seq: z.number(),
    version: z.number(),
  }).optional(),
  location: claraLocationRefSchema.optional(),
}

function event<const T extends string, D extends z.ZodType>(type: T, data: D) {
  return passthroughObject({
    ...eventBaseShape,
    type: z.literal(type),
    data,
  })
}

const threadIDShape = {
  threadID: z.string(),
}

const shellOutputSchema = passthroughObject({
  output: z.string(),
  cursor: z.number(),
  size: z.number(),
  truncated: z.boolean(),
})

export const claraEventSchema = z
  .discriminatedUnion('type', [
    event('space.updated', claraSpaceSchema),
    event(
      'thread.created',
      passthroughObject({
        ...threadIDShape,
        harnessProjectID: z.string(),
        spaceID: z.string().optional(),
        projectID: z.string().optional(),
        location: claraLocationRefSchema,
        subpath: z.string().optional(),
        parentID: z.string().optional(),
        slug: z.string(),
        title: z.string().optional(),
        agent: z.string().optional(),
        model: claraModelRefSchema.optional(),
        metadata: claraThreadMetadataSchema.optional(),
        permissions: z.array(claraPermissionRuleSchema).optional(),
        version: z.string(),
      })
    ),
    event(
      'thread.agent.selected',
      passthroughObject({
        ...threadIDShape,
        agent: z.string(),
        previous: z.string().optional(),
      })
    ),
    event(
      'thread.mode.selected',
      passthroughObject({
        ...threadIDShape,
        mode: claraThreadModeSchema,
      })
    ),
    event(
      'thread.model.selected',
      passthroughObject({
        ...threadIDShape,
        model: claraModelRefSchema,
        previous: claraModelRefSchema.optional(),
      })
    ),
    event(
      'thread.moved',
      passthroughObject({
        ...threadIDShape,
        location: claraLocationRefSchema,
        harnessProjectID: z.string(),
        subpath: z.string().optional(),
      })
    ),
    event(
      'thread.worktree.changed',
      passthroughObject({
        ...threadIDShape,
        /** `null` when the thread works in its own directory again. */
        worktree: passthroughObject({ directory: z.string() }).nullable(),
      })
    ),
    event(
      'thread.renamed',
      passthroughObject({
        ...threadIDShape,
        title: z.string(),
      })
    ),
    event(
      'thread.metadata.updated',
      passthroughObject({
        ...threadIDShape,
        metadata: claraThreadMetadataSchema,
      })
    ),
    event(
      'thread.viewed',
      passthroughObject({
        ...threadIDShape,
        idle: z.number().optional(),
      })
    ),
    event('thread.stars.updated', passthroughObject({ ...threadIDShape })),
    event('thread.archived', passthroughObject({ ...threadIDShape })),
    event('thread.unarchived', passthroughObject({ ...threadIDShape })),
    event('thread.deleted', passthroughObject({ ...threadIDShape })),
    event(
      'thread.forked',
      passthroughObject({
        ...threadIDShape,
        parentID: z.string(),
        boundary: claraThreadForkBoundarySchema,
        instructions: z.record(z.string(), z.string()).optional(),
        instructionEntries: z.unknown().optional(),
      })
    ),
    event(
      'thread.inbox.delivered',
      passthroughObject({
        ...threadIDShape,
        inboxID: z.string(),
        /**
         * The delivered item. A client keeps its user message visible while
         * the harness writes the transcript, then dedupes by message ID.
         */
        item: claraThreadInboxInfoSchema.optional(),
      })
    ),
    event(
      'thread.inbox.enqueued',
      passthroughObject({
        ...threadIDShape,
        inboxID: z.string(),
        item: claraThreadInboxItemSchema,
      })
    ),
    event(
      'thread.inbox.cancelled',
      passthroughObject({
        ...threadIDShape,
        inboxID: z.string(),
      })
    ),
    event(
      'thread.inbox.delivery.changed',
      passthroughObject({
        ...threadIDShape,
        inboxID: z.string(),
        delivery: claraThreadInboxDeliverySchema,
      })
    ),
    event('thread.execution.started', passthroughObject({ ...threadIDShape })),
    event('thread.execution.succeeded', passthroughObject({ ...threadIDShape })),
    event(
      'thread.execution.failed',
      passthroughObject({
        ...threadIDShape,
        error: claraThreadErrorSchema,
      })
    ),
    event(
      'thread.execution.interrupted',
      passthroughObject({
        ...threadIDShape,
        reason: z.enum(['user', 'shutdown', 'superseded', 'inactivity']),
      })
    ),
    event(
      'thread.synthetic',
      passthroughObject({
        ...threadIDShape,
        text: z.string(),
        description: z.string().optional(),
        metadata: z.record(z.string(), claraJsonValueSchema).optional(),
      })
    ),
    event(
      'thread.skill.activated',
      passthroughObject({
        ...threadIDShape,
        id: z.string(),
        name: z.string(),
        text: z.string(),
      })
    ),
    event(
      'thread.shell.started',
      passthroughObject({
        ...threadIDShape,
        shell: claraShellInfoSchema,
      })
    ),
    event(
      'thread.shell.ended',
      passthroughObject({
        ...threadIDShape,
        shell: claraShellInfoSchema,
        output: shellOutputSchema,
      })
    ),
    event(
      'thread.background.started',
      passthroughObject({
        ...threadIDShape,
        work: claraBackgroundWorkSchema,
      })
    ),
    event(
      'thread.background.updated',
      passthroughObject({
        ...threadIDShape,
        work: claraBackgroundWorkSchema,
      })
    ),
    event(
      'thread.background.ended',
      passthroughObject({
        ...threadIDShape,
        work: claraBackgroundWorkSchema,
      })
    ),
    event(
      'thread.step.started',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        agent: z.string(),
        model: claraModelRefSchema,
        snapshot: z.string().optional(),
        started: z.number(),
      })
    ),
    event(
      'thread.step.ended',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        finish: z.enum(['stop', 'length', 'tool-calls', 'content-filter', 'error', 'unknown']),
        rawFinish: z.string().optional(),
        native: z.record(z.string(), claraJsonValueSchema).optional(),
        cost: z.number(),
        tokens: claraTokenUsageSchema,
        snapshot: z.string().optional(),
        files: z.array(z.string()).optional(),
      })
    ),
    event(
      'thread.step.failed',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        error: claraThreadErrorSchema,
        finish: z.literal('content-filter').optional(),
        rawFinish: z.string().optional(),
        native: z.record(z.string(), claraJsonValueSchema).optional(),
        cost: z.number().optional(),
        tokens: claraTokenUsageSchema.optional(),
        snapshot: z.string().optional(),
        files: z.array(z.string()).optional(),
      })
    ),
    event(
      'thread.text.started',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        ordinal: z.number(),
      })
    ),
    event(
      'thread.text.delta',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        ordinal: z.number(),
        delta: z.string(),
      })
    ),
    event(
      'thread.text.ended',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        ordinal: z.number(),
        text: z.string(),
        native: z.record(z.string(), claraJsonValueSchema).optional(),
      })
    ),
    event(
      'thread.reasoning.started',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        ordinal: z.number(),
        native: z.record(z.string(), claraJsonValueSchema).optional(),
      })
    ),
    event(
      'thread.reasoning.delta',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        ordinal: z.number(),
        delta: z.string(),
      })
    ),
    event(
      'thread.reasoning.ended',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        ordinal: z.number(),
        text: z.string(),
        native: z.record(z.string(), claraJsonValueSchema).optional(),
      })
    ),
    event(
      'thread.tool.input.started',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        id: z.string(),
        name: z.string(),
      })
    ),
    event(
      'thread.tool.input.delta',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        id: z.string(),
        delta: z.string(),
      })
    ),
    event(
      'thread.tool.input.ended',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        id: z.string(),
        text: z.string(),
      })
    ),
    event(
      'thread.tool.called',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        id: z.string(),
        /** Lets a client that missed the start of the call still name it. */
        name: z.string().optional(),
        input: z.record(z.string(), claraJsonValueSchema),
        executed: z.boolean(),
        native: z.record(z.string(), claraJsonValueSchema).optional(),
      })
    ),
    event(
      'thread.tool.progress',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        id: z.string(),
        metadata: z.record(z.string(), claraJsonValueSchema),
      })
    ),
    event(
      'thread.tool.success',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        id: z.string(),
        content: claraToolContentTupleSchema,
        metadata: z.record(z.string(), claraJsonValueSchema).optional(),
        executed: z.boolean(),
        native: z.record(z.string(), claraJsonValueSchema).optional(),
      })
    ),
    event(
      'thread.tool.failed',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        id: z.string(),
        error: claraThreadErrorSchema,
        content: claraToolContentTupleSchema.optional(),
        metadata: z.record(z.string(), claraJsonValueSchema).optional(),
        executed: z.boolean(),
        native: z.record(z.string(), claraJsonValueSchema).optional(),
      })
    ),
    event(
      'thread.retry.scheduled',
      passthroughObject({
        ...threadIDShape,
        assistantMessageID: z.string(),
        attempt: z.number(),
        at: z.number(),
        error: claraThreadErrorSchema,
      })
    ),
    event(
      'thread.compaction.started',
      passthroughObject({
        ...threadIDShape,
        reason: z.enum(['auto', 'manual']),
        inputID: z.string().optional(),
      })
    ),
    event(
      'thread.compaction.ended',
      passthroughObject({
        ...threadIDShape,
        reason: z.enum(['auto', 'manual']),
        model: claraModelRefSchema.optional(),
        native: z.record(z.string(), claraJsonValueSchema).optional(),
        text: z.string(),
        cost: z.number().optional(),
        tokens: claraTokenUsageSchema.optional(),
      })
    ),
    event(
      'thread.compaction.failed',
      passthroughObject({
        ...threadIDShape,
        reason: z.enum(['auto', 'manual']),
        error: claraThreadErrorSchema,
        inputID: z.string().optional(),
        cost: z.number().optional(),
        tokens: claraTokenUsageSchema.optional(),
      })
    ),
    event(
      'thread.revert.staged',
      passthroughObject({
        ...threadIDShape,
        revert: claraThreadRevertSchema,
      })
    ),
    event('thread.revert.cleared', passthroughObject({ ...threadIDShape })),
    event(
      'thread.revert.committed',
      passthroughObject({
        ...threadIDShape,
        to: z.string(),
      })
    ),
    event(
      'thread.usage.updated',
      passthroughObject({
        ...threadIDShape,
        cost: z.number(),
        tokens: claraTokenUsageSchema,
        contextUsage: claraThreadContextUsageSchema.optional(),
      })
    ),
    event(
      'thread.status',
      passthroughObject({
        ...threadIDShape,
        status: claraThreadStatusSchema,
      })
    ),
    event('thread.idle', passthroughObject({ ...threadIDShape })),
    event('permission.asked', claraPermissionRequestSchema),
    event(
      'permission.replied',
      passthroughObject({
        ...threadIDShape,
        requestID: z.string(),
        reply: z.enum(['once', 'always', 'reject']),
      })
    ),
    event(
      'vcs.branch.updated',
      passthroughObject({
        branch: z.string().optional(),
      })
    ),
    event(
      'filesystem.changed',
      passthroughObject({
        file: z.string(),
        event: z.enum(['add', 'change', 'unlink']),
      })
    ),
    event(
      'form.created',
      passthroughObject({
        form: claraFormSchema,
      })
    ),
    event(
      'form.replied',
      passthroughObject({
        id: z.string(),
        threadID: z.string(),
        answer: z.record(z.string(), claraFormValueSchema),
      })
    ),
    event(
      'form.cancelled',
      passthroughObject({
        id: z.string(),
        threadID: z.string(),
      })
    ),
  ])
  .meta({ id: 'ClaraEvent' })

export type ClaraShellInfo = z.infer<typeof claraShellInfoSchema>
export type ClaraEvent = z.infer<typeof claraEventSchema>
