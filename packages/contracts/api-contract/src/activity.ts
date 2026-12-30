import { z } from 'zod'
import { claraPlanTodoSchema } from './plan.ts'
import { passthroughObject } from './schema.ts'
import { claraThreadSchema } from './threads.ts'

/** One paired harness and whether its thread lookup succeeded. */
export const claraActivityHarnessSchema = passthroughObject({
  harnessID: z.string(),
  kind: z.string(),
  label: z.string(),
  online: z.boolean(),
  ok: z.boolean(),
  createdAt: z.number(),
  code: z.string().optional(),
  message: z.string().optional(),
}).meta({ id: 'ClaraActivityHarness' })

export const claraActivityMailboxSchema = z.enum(['inbox', 'outbox']).meta({
  id: 'ClaraActivityMailbox',
})

/** A thread in Attention or Working, with its current todo plan when available. */
export const claraActivityThreadSchema = passthroughObject({
  harnessID: z.string(),
  thread: claraThreadSchema,
  mailbox: claraActivityMailboxSchema,
  todos: z.array(claraPlanTodoSchema).optional(),
  todosUnavailable: z.boolean().optional(),
  /** Plans are loaded for the most recently active threads, not every row. */
  todosSkipped: z.boolean().optional(),
}).meta({ id: 'ClaraActivityThread' })

export const claraActivityThreadsResponseSchema = passthroughObject({
  data: z.array(claraActivityThreadSchema),
  harnesses: z.array(claraActivityHarnessSchema),
}).meta({ id: 'ClaraActivityThreadsResponse' })

export type ClaraActivityHarness = z.infer<typeof claraActivityHarnessSchema>
export type ClaraActivityMailbox = z.infer<typeof claraActivityMailboxSchema>
export type ClaraActivityThread = z.infer<typeof claraActivityThreadSchema>
export type ClaraActivityThreadsResponse = z.infer<typeof claraActivityThreadsResponseSchema>
