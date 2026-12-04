import { z } from 'zod'
import { claraHarnessHostSchema } from './info.ts'
import { claraJsonValueSchema } from './json.ts'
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

export const claraSessionMetadataSchema = z.record(z.string(), claraJsonValueSchema)

export type ClaraSessionMetadata = Record<string, z.infer<typeof claraJsonValueSchema>>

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
  online: z.boolean(),
  directory: z.string(),
  canonical: z.string().optional(),
  label: z.string().optional(),
  harnessProjectIDs: z.array(z.string()),
  linked: z.boolean(),
  lastSeenAt: z.number().optional(),
  vcs: z.string().optional(),
  sandboxes: z.array(z.string()).optional(),
}).meta({ id: 'ClaraProjectLocation' })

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
 * A Clara project is one directory or repository, grouped across harnesses.
 * Locations hold the per-harness binding; within one space, locations with the
 * same canonical path collapse into one project.
 */
export const claraProjectSchema = passthroughObject({
  id: z.string(),
  spaceID: z.string(),
  canonical: z.string(),
  name: z.string().optional(),
  icon: passthroughObject({
    url: z.string().optional(),
    override: z.string().optional(),
    color: z.string().optional(),
  }).optional(),
  commands: passthroughObject({
    start: z.string().optional(),
  }).optional(),
  startupScript: z.string().optional(),
  time: passthroughObject({
    created: z.number(),
    updated: z.number(),
    active: z.number(),
    archived: z.number().optional(),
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
  commands: passthroughObject({
    start: z.string().optional(),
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
}).meta({ id: 'ClaraSpace' })

export const claraSessionStatusSchema = z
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
  .meta({ id: 'ClaraSessionStatus' })

export const claraSessionForkBoundarySchema = z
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
  .meta({ id: 'ClaraSessionForkBoundary' })

export const claraSessionRevertSchema = passthroughObject({
  messageID: z.string(),
  partID: z.string().optional(),
  snapshot: z.string().optional(),
  files: z.array(claraFileDiffSchema).optional(),
}).meta({ id: 'ClaraSessionRevert' })

export const claraSessionSchema = passthroughObject({
  id: z.string(),
  /** The paired harness that owns this session. */
  harnessID: z.string().optional(),
  /** The Clara space that resolved this session, when known. */
  spaceID: z.string().optional(),
  /** The Clara project (one directory grouped across harnesses), when known. */
  projectID: z.string().optional(),
  /** The harness's own project record for the session directory. */
  harnessProjectID: z.string(),
  parentID: z.string().optional(),
  fork: passthroughObject({
    sessionID: z.string(),
    boundary: claraSessionForkBoundarySchema,
  }).optional(),
  agent: z.string().optional(),
  model: claraModelRefSchema.optional(),
  cost: z.number(),
  tokens: claraTokenUsageSchema,
  outcome: z.enum(['succeeded', 'failed', 'interrupted']).optional(),
  time: passthroughObject({
    created: z.number(),
    updated: z.number(),
    idle: z.number().optional(),
    viewed: z.number().optional(),
    /** Hub-owned marker set when a person marks the session unread. */
    unread: z.number().optional(),
    archived: z.number().optional(),
  }),
  title: z.string().optional(),
  subpath: z.string().optional(),
  metadata: claraSessionMetadataSchema.optional(),
  permissions: z.array(claraPermissionRuleSchema).optional(),
  revert: claraSessionRevertSchema.optional(),
  location: claraLocationRefSchema,
}).meta({ id: 'ClaraSession' })

/** Per-harness result for a project-scoped session list. */
export const claraSessionsHarnessStatusSchema = passthroughObject({
  harnessID: z.string(),
  label: z.string(),
  kind: z.string(),
  online: z.boolean(),
  ok: z.boolean(),
  code: z.string().optional(),
  message: z.string().optional(),
}).meta({ id: 'ClaraSessionsHarnessStatus' })

export type ClaraSessionsHarnessStatus = z.infer<typeof claraSessionsHarnessStatusSchema>

export const claraSessionsResponseSchema = passthroughObject({
  data: z.array(claraSessionSchema),
  /** Present when a project spans more than one harness. */
  harnesses: z.array(claraSessionsHarnessStatusSchema).optional(),
  cursor: passthroughObject({
    previous: z.string().nullish(),
    next: z.string().nullish(),
  }),
}).meta({ id: 'ClaraSessionsResponse' })

export const claraSessionActiveSchema = passthroughObject({
  type: z.literal('running'),
}).meta({ id: 'ClaraSessionActive' })

export const claraSessionActiveOutputSchema = z
  .record(z.string(), claraSessionActiveSchema)
  .meta({ id: 'ClaraSessionActiveOutput' })

export const claraSessionInterruptResponseSchema = passthroughObject({
  interrupted: z.boolean(),
}).meta({ id: 'ClaraSessionInterruptResponse' })

/** How a message retraction ended: a queued prompt was cancelled, or the session was rolled back. */
export const claraSessionRetractKindSchema = z.enum(['cancelled', 'reverted'])

export const claraSessionRetractResultSchema = passthroughObject({
  kind: claraSessionRetractKindSchema,
  revert: claraSessionRevertSchema.optional(),
}).meta({ id: 'ClaraSessionRetractResult' })

/** The mailbox signals the sidebar and notifications classify a session with. */
export const claraSessionMailboxSignalsSchema = passthroughObject({
  last: z.enum(['user', 'assistant', 'none']),
  awaitingInput: z.boolean(),
  lastError: z.boolean(),
  planReply: z.boolean(),
}).meta({ id: 'ClaraSessionMailboxSignals' })

export const claraSessionSignalsSchema = passthroughObject({
  sessionID: z.string(),
  signals: claraSessionMailboxSignalsSchema,
}).meta({ id: 'ClaraSessionSignals' })

export const claraSessionSignalsResponseSchema = passthroughObject({
  data: z.array(claraSessionSignalsSchema),
}).meta({ id: 'ClaraSessionSignalsResponse' })

export type ClaraSessionSignals = z.infer<typeof claraSessionSignalsSchema>

export type ClaraSessionSignalsResponse = z.infer<typeof claraSessionSignalsResponseSchema>

export const claraSessionInboxDeliverySchema = z.enum(['steer', 'queue'])

export type ClaraSessionInboxDelivery = z.infer<typeof claraSessionInboxDeliverySchema>

export const claraSessionInboxUserPayloadSchema = passthroughObject({
  text: z.string(),
  files: z.array(claraPromptFileAttachmentSchema).optional(),
  agents: z.array(claraPromptAgentAttachmentSchema).optional(),
  skills: z.array(claraPromptSkillAttachmentSchema).optional(),
  metadata: z.record(z.string(), claraJsonValueSchema).optional(),
}).meta({ id: 'ClaraSessionInboxUserPayload' })

export const claraSessionInboxSyntheticPayloadSchema = passthroughObject({
  text: z.string(),
  description: z.string().optional(),
  metadata: z.record(z.string(), claraJsonValueSchema).optional(),
}).meta({ id: 'ClaraSessionInboxSyntheticPayload' })

export const claraSessionInboxCompactionPayloadSchema = passthroughObject({}).meta({
  id: 'ClaraSessionInboxCompactionPayload',
})

export const claraSessionInboxMovePayloadSchema = passthroughObject({
  harnessProjectID: z.string(),
  subpath: z.string().optional(),
  location: claraLocationRefSchema,
}).meta({ id: 'ClaraSessionInboxMovePayload' })

export const claraSessionInboxItemSchema = z
  .discriminatedUnion('type', [
    passthroughObject({
      type: z.literal('user'),
      payload: claraSessionInboxUserPayloadSchema,
      delivery: claraSessionInboxDeliverySchema,
    }),
    passthroughObject({
      type: z.literal('synthetic'),
      payload: claraSessionInboxSyntheticPayloadSchema,
      delivery: claraSessionInboxDeliverySchema,
    }),
    passthroughObject({
      type: z.literal('compaction'),
      payload: claraSessionInboxCompactionPayloadSchema,
      delivery: claraSessionInboxDeliverySchema,
    }),
    passthroughObject({
      type: z.literal('move'),
      payload: claraSessionInboxMovePayloadSchema,
      delivery: claraSessionInboxDeliverySchema,
    }),
  ])
  .meta({ id: 'ClaraSessionInboxItem' })

const inboxBaseShape = {
  id: z.string(),
  sessionID: z.string(),
  time: passthroughObject({
    created: z.number(),
  }),
  delivery: claraSessionInboxDeliverySchema,
}

export const claraSessionInboxUserSchema = passthroughObject({
  ...inboxBaseShape,
  type: z.literal('user'),
  payload: claraSessionInboxUserPayloadSchema,
}).meta({ id: 'ClaraSessionInboxUser' })

export const claraSessionInboxSyntheticSchema = passthroughObject({
  ...inboxBaseShape,
  type: z.literal('synthetic'),
  payload: claraSessionInboxSyntheticPayloadSchema,
}).meta({ id: 'ClaraSessionInboxSynthetic' })

export const claraSessionInboxCompactionSchema = passthroughObject({
  ...inboxBaseShape,
  type: z.literal('compaction'),
  payload: claraSessionInboxCompactionPayloadSchema,
}).meta({ id: 'ClaraSessionInboxCompaction' })

export const claraSessionInboxMoveSchema = passthroughObject({
  ...inboxBaseShape,
  type: z.literal('move'),
  payload: claraSessionInboxMovePayloadSchema,
}).meta({ id: 'ClaraSessionInboxMove' })

export const claraSessionInboxInfoSchema = z
  .union([
    claraSessionInboxUserSchema,
    claraSessionInboxSyntheticSchema,
    claraSessionInboxCompactionSchema,
    claraSessionInboxMoveSchema,
  ])
  .meta({ id: 'ClaraSessionInboxInfo' })

export const claraSessionInboxListSchema = z.array(claraSessionInboxInfoSchema)

export type ClaraSpace = z.infer<typeof claraSpaceSchema>
export type ClaraProject = z.infer<typeof claraProjectSchema>
export type ClaraProjectLocation = z.infer<typeof claraProjectLocationSchema>
export type ClaraHarnessProject = z.infer<typeof claraHarnessProjectSchema>
export type ClaraSessionStatus = z.infer<typeof claraSessionStatusSchema>
export type ClaraSessionForkBoundary = z.infer<typeof claraSessionForkBoundarySchema>
export type ClaraSessionRevert = z.infer<typeof claraSessionRevertSchema>
export type ClaraSession = z.infer<typeof claraSessionSchema>
export type ClaraSessionTokens = ClaraTokenUsage
export type ClaraSessionsResponse = z.infer<typeof claraSessionsResponseSchema>
export type ClaraSessionActive = z.infer<typeof claraSessionActiveSchema>
export type ClaraSessionActiveOutput = z.infer<typeof claraSessionActiveOutputSchema>
export type ClaraSessionInterruptResponse = z.infer<typeof claraSessionInterruptResponseSchema>
export type ClaraSessionRetractResult = z.infer<typeof claraSessionRetractResultSchema>
export type ClaraSessionInboxUserPayload = z.infer<typeof claraSessionInboxUserPayloadSchema>
export type ClaraSessionInboxSyntheticPayload = z.infer<
  typeof claraSessionInboxSyntheticPayloadSchema
>
export type ClaraSessionInboxCompactionPayload = z.infer<
  typeof claraSessionInboxCompactionPayloadSchema
>
export type ClaraSessionInboxMovePayload = z.infer<typeof claraSessionInboxMovePayloadSchema>
export type ClaraSessionInboxItem = z.infer<typeof claraSessionInboxItemSchema>
export type ClaraSessionInboxUser = z.infer<typeof claraSessionInboxUserSchema>
export type ClaraSessionInboxSynthetic = z.infer<typeof claraSessionInboxSyntheticSchema>
export type ClaraSessionInboxCompaction = z.infer<typeof claraSessionInboxCompactionSchema>
export type ClaraSessionInboxMove = z.infer<typeof claraSessionInboxMoveSchema>
export type ClaraSessionInboxInfo = z.infer<typeof claraSessionInboxInfoSchema>
