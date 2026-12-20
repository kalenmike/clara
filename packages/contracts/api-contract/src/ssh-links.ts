import { z } from 'zod'

export const claraSshLinkStateSchema = z.enum(['stopped', 'connecting', 'open', 'running', 'error'])

export const claraSshLinkAdapterStateSchema = z.enum([
  'stopped',
  'starting',
  'running',
  'stopping',
  'error',
])

export const claraSshLinkAdapterSchema = z
  .object({
    harnessId: z.string(),
    kind: z.string(),
    label: z.string(),
    state: claraSshLinkAdapterStateSchema,
    online: z.boolean(),
    error: z.string().optional(),
  })
  .meta({ id: 'ClaraSshLinkAdapter' })

export type ClaraSshLinkAdapter = z.infer<typeof claraSshLinkAdapterSchema>

export const claraSshLinkSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    alias: z.string().optional(),
    hostname: z.string().optional(),
    user: z.string().optional(),
    port: z.number().int().optional(),
    remotePort: z.number().int(),
    desired: z.enum(['up', 'down']),
    state: claraSshLinkStateSchema,
    reachable: z.boolean(),
    error: z.string().optional(),
    since: z.string().optional(),
    adapters: z.array(claraSshLinkAdapterSchema),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .meta({ id: 'ClaraSshLink' })

export type ClaraSshLink = z.infer<typeof claraSshLinkSchema>

export const claraSshLinkInputSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(128).optional(),
    alias: z.string().trim().min(1).max(128).optional(),
    hostname: z.string().trim().min(1).max(253).optional(),
    user: z.string().trim().min(1).max(64).optional(),
    port: z.number().int().min(1).max(65_535).optional(),
    remotePort: z.number().int().min(1).max(65_535),
  })
  .meta({ id: 'ClaraSshLinkInput' })

export type ClaraSshLinkInput = z.infer<typeof claraSshLinkInputSchema>

export const claraSshLinkUpdateSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(128).optional(),
    alias: z.string().trim().max(128).optional(),
    hostname: z.string().trim().max(253).optional(),
    user: z.string().trim().max(64).optional(),
    port: z.number().int().min(1).max(65_535).optional(),
    remotePort: z.number().int().min(1).max(65_535).optional(),
  })
  .meta({ id: 'ClaraSshLinkUpdate' })

export type ClaraSshLinkUpdate = z.infer<typeof claraSshLinkUpdateSchema>

export const claraSshLinkListSchema = z
  .object({ links: z.array(claraSshLinkSchema) })
  .meta({ id: 'ClaraSshLinkList' })

export type ClaraSshLinkList = z.infer<typeof claraSshLinkListSchema>

export const claraSshLinkResponseSchema = z
  .object({ link: claraSshLinkSchema })
  .meta({ id: 'ClaraSshLinkResponse' })

export type ClaraSshLinkResponse = z.infer<typeof claraSshLinkResponseSchema>

export const claraSshLinkRemoveResponseSchema = z
  .object({ ok: z.literal(true) })
  .meta({ id: 'ClaraSshLinkRemoveResponse' })

export type ClaraSshLinkRemoveResponse = z.infer<typeof claraSshLinkRemoveResponseSchema>

export const claraSshLinkLogSourceSchema = z.enum(['link', 'adapter'])

export const claraSshLinkLogEntrySchema = z
  .object({
    at: z.string(),
    source: claraSshLinkLogSourceSchema,
    harnessId: z.string().optional(),
    line: z.string(),
  })
  .meta({ id: 'ClaraSshLinkLogEntry' })

export const claraSshLinkLogsResponseSchema = z
  .object({
    linkId: z.string(),
    entries: z.array(claraSshLinkLogEntrySchema),
    truncated: z.boolean(),
  })
  .meta({ id: 'ClaraSshLinkLogsResponse' })

export type ClaraSshLinkLogsResponse = z.infer<typeof claraSshLinkLogsResponseSchema>
