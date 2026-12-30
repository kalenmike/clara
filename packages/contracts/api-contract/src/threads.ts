import { z } from 'zod'
import { claraHarnessHostSchema } from './info.ts'
import { claraJsonValueSchema } from './json.ts'
import { claraMessageOriginSchema, claraThreadMessagesHistorySchema } from './messages.ts'
import { claraModelRefSchema, claraTokenUsageSchema, type ClaraTokenUsage } from './models.ts'
import { claraPermissionRuleSchema } from './permissions.ts'
import {
  claraPromptAgentAttachmentSchema,
  claraPromptFileAttachmentSchema,
  claraPromptSkillAttachmentSchema,
} from './prompt.ts'
import { passthroughObject } from './schema.ts'
import { claraLocationRefSchema } from './server.ts'
import { claraFileDiffSchema } from './vcs.ts'

export const claraThreadMetadataSchema = z.record(z.string(), claraJsonValueSchema)

export type ClaraThreadMetadata = Record<string, z.infer<typeof claraJsonValueSchema>>

/**
 * One harness binding under a Clara project: a harness, a directory, and the
 * harness project records that resolve to it. Locations are a structural child
 * of a project, not a top-level Clara noun.
 */
export const claraProjectLocationSchema = passthroughObject({
  id: z.string(),
  projectID: z.string(),
  harnessID: z.string(),
  harnessKind: z.string(),
  harnessLabel: z.string(),
  harnessHost: claraHarnessHostSchema.optional(),
  /** The device this harness runs on; matches `ClaraSpaceDevice.hostID`. */
  hostID: z.string().optional(),
  online: z.boolean(),
  directory: z.string(),
  canonical: z.string().optional(),
  label: z.string().optional(),
  harnessProjectIDs: z.array(z.string()),
  linked: z.boolean(),
  lastSeenAt: z.number().optional(),
  vcs: z.string().optional(),
  sandboxes: z.array(z.string()).optional(),
  /** The harness reports that this folder no longer exists. */
  missing: z.boolean().optional(),
}).meta({ id: 'ClaraProjectLocation' })

/**
 * A machine or container that runs harness adapters. Every harness on it can
 * open the same folders, so projects are added per device.
 */
export const claraSpaceDeviceSchema = passthroughObject({
  /** Groups adapters in one response; it can change, so clients never store it. */
  hostID: z.string(),
  name: z.string(),
  type: z.enum(['local', 'ssh', 'docker']),
  online: z.boolean(),
  harnesses: z.array(
    passthroughObject({
      harnessID: z.string(),
      kind: z.string(),
      label: z.string(),
      online: z.boolean(),
    })
  ),
}).meta({ id: 'ClaraSpaceDevice' })

/** The harness's own project record. Workspaces link Clara projects to it. */
export const claraHarnessProjectSchema = passthroughObject({
  id: z.string(),
  canonical: z.string(),
  vcs: z.string().optional(),
  name: z.string().optional(),
  icon: passthroughObject({
    url: z.string().optional(),
    override: z.string().optional(),
    color: z.string().optional(),
  }).optional(),
  commands: passthroughObject({
    start: z.string().optional(),
  }).optional(),
  time: passthroughObject({
    created: z.number(),
    updated: z.number(),
    active: z.number(),
    archived: z.number().optional(),
  }),
  sandboxes: z.array(z.string()),
}).meta({ id: 'ClaraHarnessProject' })

/**
 * A Clara project is one directory or repository, grouped across devices and
 * harnesses. Locations hold the per-harness binding; within one space, one
 * folder on one device is always one project.
 */
export const claraProjectSchema = passthroughObject({
  id: z.string(),
  spaceID: z.string(),
  canonical: z.string(),
  name: z.string().optional(),
  time: passthroughObject({
    created: z.number(),
    updated: z.number(),
  }),
  defaultLocationID: z.string().optional(),
  locations: z.array(claraProjectLocationSchema),
}).meta({ id: 'ClaraProject' })

/**
 * A Clara space is the user-owned container. A space groups projects, and a
 * project groups the harness locations that share one directory.
 */
export const claraSpaceSchema = passthroughObject({
  id: z.string(),
  name: z.string().optional(),
  icon: passthroughObject({
    url: z.string().optional(),
    override: z.string().optional(),
    color: z.string().optional(),
  }).optional(),
  startupScript: z.string().optional(),
  time: passthroughObject({
    created: z.number(),
    updated: z.number(),
    active: z.number(),
    archived: z.number().optional(),
  }),
  defaultProjectID: z.string().optional(),
  projects: z.array(claraProjectSchema),
  /** Devices the person added to this space. */
  devices: z.array(claraSpaceDeviceSchema).optional(),
  /** Projects holding copies of one repository, oldest first, to offer merging. */
  mergeSuggestions: z.array(passthroughObject({ projectIDs: z.array(z.string()) })).optional(),
}).meta({ id: 'ClaraSpace' })

export const claraThreadStatusSchema = z
  .discriminatedUnion('type', [
    passthroughObject({
      type: z.literal('idle'),
    }),
    passthroughObject({
      type: z.literal('retry'),
      attempt: z.number(),
      message: z.string(),
      action: passthroughObject({
        reason: z.string(),
        provider: z.string(),
        title: z.string(),
        message: z.string(),
        label: z.string(),
        link: z.string().optional(),
      }).optional(),
      next: z.number(),
    }),
    passthroughObject({
      type: z.literal('busy'),
    }),
  ])
  .meta({ id: 'ClaraThreadStatus' })

export const claraThreadForkBoundarySchema = z
  .discriminatedUnion('type', [
    passthroughObject({
      type: z.literal('before'),
      messageID: z.string(),
    }),
    passthroughObject({
      type: z.literal('through'),
      messageID: z.string(),
    }),
  ])
  .meta({ id: 'ClaraThreadForkBoundary' })

export const claraThreadRevertSchema = passthroughObject({
  messageID: z.string(),
  partID: z.string().optional(),
  snapshot: z.string().optional(),
  files: z.array(claraFileDiffSchema).optional(),
}).meta({ id: 'ClaraThreadRevert' })

/** The Clara access mode a thread runs in. */
export const claraThreadModeKindSchema = z
  .enum(['plan', 'act', 'custom'])
  .meta({ id: 'ClaraThreadModeKind' })

/**
 * A thread's effective mode. `label` is what the harness calls it: Plan, Act,
 * Auto, Build, or a custom agent name. `planAvailable` is false when the
 * harness cannot enforce a read-only planning mode for this thread.
 */
export const claraThreadModeSchema = passthroughObject({
  kind: claraThreadModeKindSchema,
  label: z.string(),
  optionID: z.string().optional(),
  planAvailable: z.boolean(),
}).meta({ id: 'ClaraThreadMode' })

/** One selectable mode in the harness-specific settings modal. */
export const claraThreadModeOptionSchema = passthroughObject({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
  kind: claraThreadModeKindSchema,
}).meta({ id: 'ClaraThreadModeOption' })

export const claraThreadModesSchema = passthroughObject({
  current: claraThreadModeSchema,
  groupLabel: z.string().optional(),
  options: z.array(claraThreadModeOptionSchema),
}).meta({ id: 'ClaraThreadModes' })

/** The mailbox signals the sidebar and notifications classify a thread with. */
export const claraThreadMailboxSignalsSchema = passthroughObject({
  last: z.enum(['user', 'assistant', 'none']),
  awaitingInput: z.boolean(),
  lastError: z.boolean(),
  planReply: z.boolean(),
}).meta({ id: 'ClaraThreadMailboxSignals' })

export const claraThreadContextUsageSchema = passthroughObject({
  used: z.number(),
  limit: z.number().optional(),
}).meta({ id: 'ClaraThreadContextUsage' })

export type ClaraThreadContextUsage = z.infer<typeof claraThreadContextUsageSchema>

export const claraThreadSchema = passthroughObject({
  /** The hub-owned public thread ID. */
  id: z.string(),
  /** The adapter's own session/thread ID, kept for diagnostics and routing. */
  harnessThreadID: z.string().optional(),
  /** The paired harness that owns this thread. */
  harnessID: z.string().optional(),
  /** The Clara space that resolved this thread, when known. */
  spaceID: z.string().optional(),
  /** The Clara project (one directory grouped across harnesses), when known. */
  projectID: z.string().optional(),
  /** The hub-owned Case this thread is linked to, when one exists. */
  caseID: z.string().optional(),
  /**
   * True when the hub reconstructed this row from saved history because the
   * adapter did not return it. Such rows are read-only metadata until the
   * adapter reconnects and are never reported as running.
   */
  saved: z.boolean().optional(),
  /**
   * True when the harness only lets this thread be read and stopped, such as a
   * sub-agent run that has no harness session of its own to continue.
   */
  readOnly: z.boolean().optional(),
  /** Hub capture state for a row served from saved history. */
  history: claraThreadMessagesHistorySchema.optional(),
  /**
   * Hub-maintained mailbox summary from live harness events and the latest
   * opened page. Present without reading transcript history on list loads.
   */
  signals: claraThreadMailboxSignalsSchema.optional(),
  /** The harness's own project record for the thread directory. */
  harnessProjectID: z.string(),
  parentID: z.string().optional(),
  fork: passthroughObject({
    threadID: z.string(),
    boundary: claraThreadForkBoundarySchema,
  }).optional(),
  agent: z.string().optional(),
  mode: claraThreadModeSchema.optional(),
  model: claraModelRefSchema.optional(),
  cost: z.number(),
  /** False when the harness reports token counts without a monetary charge. */
  costReported: z.boolean().optional(),
  /** A monetary estimate calculated by the harness. */
  estimatedCost: z.number().optional(),
  /** Context occupied by the latest model request and the active context window. */
  contextUsage: claraThreadContextUsageSchema.optional(),
  tokens: claraTokenUsageSchema,
  outcome: z.enum(['succeeded', 'failed', 'interrupted']).optional(),
  time: passthroughObject({
    created: z.number(),
    updated: z.number(),
    idle: z.number().optional(),
    viewed: z.number().optional(),
    /** Hub-owned marker set when a person marks the thread unread. */
    unread: z.number().optional(),
    archived: z.number().optional(),
    /** When the thread last became a new Attention item, including a return from Snoozed or Archived. */
    inboxed: z.number().optional(),
  }),
  title: z.string().optional(),
  subpath: z.string().optional(),
  metadata: claraThreadMetadataSchema.optional(),
  permissions: z.array(claraPermissionRuleSchema).optional(),
  revert: claraThreadRevertSchema.optional(),
  location: claraLocationRefSchema,
  /**
   * The linked Git worktree the agent is working in, when the harness itself
   * stays in `location`. Only Git views follow it.
   */
  worktree: passthroughObject({ directory: z.string() }).optional(),
  /**
   * Whether the thread's agent has a native to-do tool, when that varies
   * within a harness. Absent means the harness has not said.
   */
  todoTool: z.boolean().optional(),
}).meta({ id: 'ClaraThread' })

/** Per-harness result for a project-scoped thread list. */
export const claraThreadsHarnessStatusSchema = passthroughObject({
  harnessID: z.string(),
  label: z.string(),
  kind: z.string(),
  online: z.boolean(),
  ok: z.boolean(),
  code: z.string().optional(),
  message: z.string().optional(),
}).meta({ id: 'ClaraThreadsHarnessStatus' })

export type ClaraThreadsHarnessStatus = z.infer<typeof claraThreadsHarnessStatusSchema>

export const claraThreadsResponseSchema = passthroughObject({
  data: z.array(claraThreadSchema),
  /** Present when a project spans more than one harness. */
  harnesses: z.array(claraThreadsHarnessStatusSchema).optional(),
  cursor: passthroughObject({
    previous: z.string().nullish(),
    next: z.string().nullish(),
  }),
}).meta({ id: 'ClaraThreadsResponse' })

export const claraThreadActiveSchema = passthroughObject({
  type: z.literal('running'),
}).meta({ id: 'ClaraThreadActive' })

export const claraThreadActiveOutputSchema = z
  .record(z.string(), claraThreadActiveSchema)
  .meta({ id: 'ClaraThreadActiveOutput' })

/**
 * Work a thread still owns after its turn settles. The turn is idle, so this
 * stays separate from the running map used for interrupts and composer state.
 */
export const claraThreadWaitingSchema = passthroughObject({
  type: z.literal('background'),
  count: z.number().int().positive(),
}).meta({ id: 'ClaraThreadWaiting' })

export const claraThreadWaitingOutputSchema = z
  .record(z.string(), claraThreadWaitingSchema)
  .meta({ id: 'ClaraThreadWaitingOutput' })

export const claraThreadInterruptResponseSchema = passthroughObject({
  interrupted: z.boolean(),
}).meta({ id: 'ClaraThreadInterruptResponse' })

/** How a message retraction ended: a queued prompt was cancelled, or the thread was rolled back. */
export const claraThreadRetractKindSchema = z.enum(['cancelled', 'reverted'])

export const claraThreadRetractResultSchema = passthroughObject({
  kind: claraThreadRetractKindSchema,
  revert: claraThreadRevertSchema.optional(),
}).meta({ id: 'ClaraThreadRetractResult' })

export const claraThreadSignalsSchema = passthroughObject({
  threadID: z.string(),
  signals: claraThreadMailboxSignalsSchema,
}).meta({ id: 'ClaraThreadSignals' })

export const claraThreadSignalsResponseSchema = passthroughObject({
  data: z.array(claraThreadSignalsSchema),
}).meta({ id: 'ClaraThreadSignalsResponse' })

export type ClaraThreadSignals = z.infer<typeof claraThreadSignalsSchema>

export type ClaraThreadSignalsResponse = z.infer<typeof claraThreadSignalsResponseSchema>

/** The largest plain-text thread note the hub stores, in UTF-8 bytes. */
export const CLARA_THREAD_NOTE_MAX_BYTES = 64 * 1024

export const claraThreadNotesSchema = passthroughObject({
  threadID: z.string(),
  body: z.string(),
  /** Increments on every save so two devices can avoid overwriting each other. */
  revision: z.number().int().nonnegative(),
  /** Absent until the note has been saved once. */
  updatedAt: z.number().nullable(),
}).meta({ id: 'ClaraThreadNotes' })

export const claraThreadNotesUpdateSchema = z
  .object({
    body: z
      .string()
      .refine(
        (value) => new TextEncoder().encode(value).length <= CLARA_THREAD_NOTE_MAX_BYTES,
        `Thread notes may be at most ${CLARA_THREAD_NOTE_MAX_BYTES} bytes`
      ),
    /** Reject the save with 409 when the stored revision no longer matches. */
    expectedRevision: z.number().int().nonnegative().optional(),
  })
  .meta({ id: 'ClaraThreadNotesUpdate' })

export const claraThreadStarsSchema = passthroughObject({
  threadID: z.string(),
  /** Starred transcript row IDs, in the order they were starred. */
  messageIDs: z.array(z.string()),
}).meta({ id: 'ClaraThreadStars' })

export type ClaraThreadStars = z.infer<typeof claraThreadStarsSchema>

export type ClaraThreadNotes = z.infer<typeof claraThreadNotesSchema>
export type ClaraThreadNotesUpdate = z.infer<typeof claraThreadNotesUpdateSchema>

/** The most threads one archive job can carry. */
export const CLARA_THREAD_ARCHIVE_LIMIT = 500

export const claraThreadArchiveInputSchema = z
  .object({
    /** Client-chosen ID that ties the response to the client's pending rows. */
    jobID: z.string().min(1).max(128),
    threadIDs: z.array(z.string().min(1)).min(1).max(CLARA_THREAD_ARCHIVE_LIMIT),
  })
  .meta({ id: 'ClaraThreadArchiveInput' })

export type ClaraThreadArchiveInput = z.infer<typeof claraThreadArchiveInputSchema>

export const claraThreadArchiveResponseSchema = passthroughObject({
  jobID: z.string(),
  /** Requested threads that were not archived; empty when every one was. */
  failed: z.array(z.string()),
}).meta({ id: 'ClaraThreadArchiveResponse' })

export type ClaraThreadArchiveResponse = z.infer<typeof claraThreadArchiveResponseSchema>

export const claraThreadInboxDeliverySchema = z.enum(['steer', 'queue'])

export type ClaraThreadInboxDelivery = z.infer<typeof claraThreadInboxDeliverySchema>

export const claraThreadInboxUserPayloadSchema = passthroughObject({
  text: z.string(),
  origin: claraMessageOriginSchema.optional(),
  files: z.array(claraPromptFileAttachmentSchema).optional(),
  agents: z.array(claraPromptAgentAttachmentSchema).optional(),
  skills: z.array(claraPromptSkillAttachmentSchema).optional(),
  metadata: z.record(z.string(), claraJsonValueSchema).optional(),
}).meta({ id: 'ClaraThreadInboxUserPayload' })

export const claraThreadInboxSyntheticPayloadSchema = passthroughObject({
  text: z.string(),
  origin: claraMessageOriginSchema.optional(),
  description: z.string().optional(),
  metadata: z.record(z.string(), claraJsonValueSchema).optional(),
}).meta({ id: 'ClaraThreadInboxSyntheticPayload' })

export const claraThreadInboxCompactionPayloadSchema = passthroughObject({}).meta({
  id: 'ClaraThreadInboxCompactionPayload',
})

export const claraThreadInboxMovePayloadSchema = passthroughObject({
  harnessProjectID: z.string(),
  subpath: z.string().optional(),
  location: claraLocationRefSchema,
}).meta({ id: 'ClaraThreadInboxMovePayload' })

export const claraThreadInboxItemSchema = z
  .discriminatedUnion('type', [
    passthroughObject({
      type: z.literal('user'),
      payload: claraThreadInboxUserPayloadSchema,
      delivery: claraThreadInboxDeliverySchema,
    }),
    passthroughObject({
      type: z.literal('synthetic'),
      payload: claraThreadInboxSyntheticPayloadSchema,
      delivery: claraThreadInboxDeliverySchema,
    }),
    passthroughObject({
      type: z.literal('compaction'),
      payload: claraThreadInboxCompactionPayloadSchema,
      delivery: claraThreadInboxDeliverySchema,
    }),
    passthroughObject({
      type: z.literal('move'),
      payload: claraThreadInboxMovePayloadSchema,
      delivery: claraThreadInboxDeliverySchema,
    }),
  ])
  .meta({ id: 'ClaraThreadInboxItem' })

const inboxBaseShape = {
  id: z.string(),
  threadID: z.string(),
  time: passthroughObject({
    created: z.number(),
  }),
  delivery: claraThreadInboxDeliverySchema,
}

export const claraThreadInboxUserSchema = passthroughObject({
  ...inboxBaseShape,
  type: z.literal('user'),
  payload: claraThreadInboxUserPayloadSchema,
}).meta({ id: 'ClaraThreadInboxUser' })

export const claraThreadInboxSyntheticSchema = passthroughObject({
  ...inboxBaseShape,
  type: z.literal('synthetic'),
  payload: claraThreadInboxSyntheticPayloadSchema,
}).meta({ id: 'ClaraThreadInboxSynthetic' })

export const claraThreadInboxCompactionSchema = passthroughObject({
  ...inboxBaseShape,
  type: z.literal('compaction'),
  payload: claraThreadInboxCompactionPayloadSchema,
}).meta({ id: 'ClaraThreadInboxCompaction' })

export const claraThreadInboxMoveSchema = passthroughObject({
  ...inboxBaseShape,
  type: z.literal('move'),
  payload: claraThreadInboxMovePayloadSchema,
}).meta({ id: 'ClaraThreadInboxMove' })

export const claraThreadInboxInfoSchema = z
  .union([
    claraThreadInboxUserSchema,
    claraThreadInboxSyntheticSchema,
    claraThreadInboxCompactionSchema,
    claraThreadInboxMoveSchema,
  ])
  .meta({ id: 'ClaraThreadInboxInfo' })

export const claraThreadInboxListSchema = z.array(claraThreadInboxInfoSchema)

export type ClaraSpace = z.infer<typeof claraSpaceSchema>
export type ClaraSpaceDevice = z.infer<typeof claraSpaceDeviceSchema>
export type ClaraProject = z.infer<typeof claraProjectSchema>
export type ClaraProjectLocation = z.infer<typeof claraProjectLocationSchema>
export type ClaraHarnessProject = z.infer<typeof claraHarnessProjectSchema>
export type ClaraThreadStatus = z.infer<typeof claraThreadStatusSchema>
export type ClaraThreadModeKind = z.infer<typeof claraThreadModeKindSchema>
export type ClaraThreadMode = z.infer<typeof claraThreadModeSchema>
export type ClaraThreadModeOption = z.infer<typeof claraThreadModeOptionSchema>
export type ClaraThreadModes = z.infer<typeof claraThreadModesSchema>
export type ClaraThreadForkBoundary = z.infer<typeof claraThreadForkBoundarySchema>
export type ClaraThreadRevert = z.infer<typeof claraThreadRevertSchema>
export type ClaraThread = z.infer<typeof claraThreadSchema>
export type ClaraThreadMailboxSignals = z.infer<typeof claraThreadMailboxSignalsSchema>
export type ClaraThreadTokens = ClaraTokenUsage
export type ClaraThreadsResponse = z.infer<typeof claraThreadsResponseSchema>
export type ClaraThreadActive = z.infer<typeof claraThreadActiveSchema>
export type ClaraThreadActiveOutput = z.infer<typeof claraThreadActiveOutputSchema>
export type ClaraThreadWaiting = z.infer<typeof claraThreadWaitingSchema>
export type ClaraThreadWaitingOutput = z.infer<typeof claraThreadWaitingOutputSchema>
export type ClaraThreadInterruptResponse = z.infer<typeof claraThreadInterruptResponseSchema>
export type ClaraThreadRetractResult = z.infer<typeof claraThreadRetractResultSchema>
export type ClaraThreadInboxUserPayload = z.infer<typeof claraThreadInboxUserPayloadSchema>
export type ClaraThreadInboxSyntheticPayload = z.infer<
  typeof claraThreadInboxSyntheticPayloadSchema
>
export type ClaraThreadInboxCompactionPayload = z.infer<
  typeof claraThreadInboxCompactionPayloadSchema
>
export type ClaraThreadInboxMovePayload = z.infer<typeof claraThreadInboxMovePayloadSchema>
export type ClaraThreadInboxItem = z.infer<typeof claraThreadInboxItemSchema>
export type ClaraThreadInboxUser = z.infer<typeof claraThreadInboxUserSchema>
export type ClaraThreadInboxSynthetic = z.infer<typeof claraThreadInboxSyntheticSchema>
export type ClaraThreadInboxCompaction = z.infer<typeof claraThreadInboxCompactionSchema>
export type ClaraThreadInboxMove = z.infer<typeof claraThreadInboxMoveSchema>
export type ClaraThreadInboxInfo = z.infer<typeof claraThreadInboxInfoSchema>
