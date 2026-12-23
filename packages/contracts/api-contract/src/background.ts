import { z } from 'zod'
import { passthroughObject } from './schema.ts'

/**
 * What a piece of background work runs: a shell `command` (including monitors),
 * a delegated `agent` (a subagent the harness does not report as a Thread), or
 * any other long-running `tool` call.
 */
export const claraBackgroundWorkKindSchema = z.enum(['command', 'agent', 'tool']).meta({
  id: 'ClaraBackgroundWorkKind',
})

export const claraBackgroundWorkStatusSchema = z
  .enum(['running', 'completed', 'failed', 'stopped'])
  .meta({ id: 'ClaraBackgroundWorkStatus' })

/**
 * A harness tool call that keeps executing after it returned control to the
 * model, such as a backgrounded shell command or subagent. It belongs to a
 * Thread but outlives the turn that started it: the Thread can be idle while
 * the work still uses the device.
 */
export const claraBackgroundWorkSchema = passthroughObject({
  /** Harness-assigned ID, unique within the Thread. */
  id: z.string(),
  kind: claraBackgroundWorkKindSchema,
  /** Tool or agent name, such as `Bash` or `general-purpose`. */
  name: z.string(),
  status: claraBackgroundWorkStatusSchema,
  description: z.string().optional(),
  /** The shell command line, for `command` work. */
  command: z.string().optional(),
  /** The newest one-line progress or final summary. */
  summary: z.string().optional(),
  /** The tool call that started the work. */
  toolID: z.string().optional(),
  assistantMessageID: z.string().optional(),
  time: passthroughObject({
    started: z.number(),
    updated: z.number().optional(),
    completed: z.number().optional(),
  }),
}).meta({ id: 'ClaraBackgroundWork' })

/** One running piece of background work and the Thread that owns it. */
export const claraThreadBackgroundWorkSchema = passthroughObject({
  threadID: z.string(),
  work: claraBackgroundWorkSchema,
}).meta({ id: 'ClaraThreadBackgroundWork' })

/** `GET /harness/v1/threads/background`: every running piece of background work. */
export const claraThreadBackgroundResponseSchema = passthroughObject({
  data: z.array(claraThreadBackgroundWorkSchema),
}).meta({ id: 'ClaraThreadBackgroundResponse' })

export type ClaraBackgroundWorkKind = z.infer<typeof claraBackgroundWorkKindSchema>
export type ClaraBackgroundWorkStatus = z.infer<typeof claraBackgroundWorkStatusSchema>
export type ClaraBackgroundWork = z.infer<typeof claraBackgroundWorkSchema>
export type ClaraThreadBackgroundWork = z.infer<typeof claraThreadBackgroundWorkSchema>
export type ClaraThreadBackgroundResponse = z.infer<typeof claraThreadBackgroundResponseSchema>
