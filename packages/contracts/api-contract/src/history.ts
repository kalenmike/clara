import { z } from 'zod'
import { claraThreadMessagesHistoryStatusSchema } from './messages.ts'
import { passthroughObject } from './schema.ts'

/** Latest current message preview shown in an offline history listing. */
export const claraHistoryLatestMessageSchema = passthroughObject({
  preview: z.string(),
  author: z.string().optional(),
}).meta({ id: 'ClaraHistoryLatestMessage' })

/** One thread captured in the hub transcript log, readable without its adapter. */
export const claraHistoryThreadSchema = passthroughObject({
  /** The hub-owned public thread ID. */
  threadID: z.string(),
  /** The hub title override or latest adapter title, when one is known. */
  title: z.string().optional(),
  harnessID: z.string().optional(),
  harnessThreadID: z.string().optional(),
  spaceID: z.string().optional(),
  projectID: z.string().optional(),
  locationID: z.string().optional(),
  directory: z.string().optional(),
  harnessProjectID: z.string().optional(),
  status: claraThreadMessagesHistoryStatusSchema,
  createdAt: z.number(),
  updatedAt: z.number(),
  lastCaptureAt: z.number().optional(),
  lastError: z.string().optional(),
  gap: z.string().optional(),
  /** Number of messages in the current visible transcript view. */
  messageCount: z.number().int().nonnegative(),
  latestMessage: claraHistoryLatestMessageSchema.optional(),
}).meta({ id: 'ClaraHistoryThread' })

export const claraHistoryThreadsResponseSchema = passthroughObject({
  data: z.array(claraHistoryThreadSchema),
}).meta({ id: 'ClaraHistoryThreadsResponse' })

export type ClaraHistoryLatestMessage = z.infer<typeof claraHistoryLatestMessageSchema>
export type ClaraHistoryThread = z.infer<typeof claraHistoryThreadSchema>
export type ClaraHistoryThreadsResponse = z.infer<typeof claraHistoryThreadsResponseSchema>
