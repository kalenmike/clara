import { z } from 'zod'

export const agentInfoSchema = z.object({
  version: z.string(),
  protocol: z.number(),
  opencodeVersion: z.string().optional(),
  room: z.string().optional(),
  pushPublicKey: z.string().optional(),
  syncEnabled: z.boolean().optional(),
  syncIntervalMs: z.number().optional(),
  orchestration: z.boolean().optional(),
})

export const apiInfoSchema = z.object({
  server: z.object({
    version: z.string(),
    protocol: z.number(),
    startedAt: z.number(),
    pid: z.number(),
  }),
  harness: z.object({
    configured: z.boolean(),
    generation: z.number(),
    paired: z.number(),
    online: z.number(),
    lastError: z.string().nullable(),
  }),
  agent: agentInfoSchema,
  api: z.object({
    version: z.literal('v1'),
    openapi: z.string(),
    docs: z.string(),
  }),
})

export type ApiInfo = z.infer<typeof apiInfoSchema>

/** The machine or container an adapter runs on, as seen in pickers. */
export const claraHarnessHostSchema = z.object({
  deviceID: z.string().optional(),
  hostname: z.string().optional(),
  platform: z.string().optional(),
  arch: z.string().optional(),
  container: z
    .object({
      runtime: z.enum(['docker', 'podman', 'kubernetes', 'other']).optional(),
    })
    .optional(),
  installMethod: z.enum(['local', 'ssh', 'docker']).optional(),
})

export type ClaraHarnessHost = z.infer<typeof claraHarnessHostSchema>

/** How a paired adapter reaches the hub. */
export const claraHarnessTransportSchema = z
  .enum(['local', 'relay', 'forward'])
  .meta({ id: 'ClaraHarnessTransport' })

export type ClaraHarnessTransport = z.infer<typeof claraHarnessTransportSchema>

export const claraHarnessLifecycleSchema = z
  .object({
    state: z.enum(['online', 'offline', 'starting', 'stopping', 'error']),
    desired: z.enum(['running', 'stopped']),
    reason: z
      .enum([
        'start_failed',
        'start_timeout',
        'connection_lost',
        'stop_failed',
        'stop_timeout',
        'returned_after_stop',
        'harness_unreachable',
      ])
      .optional(),
    message: z.string().optional(),
    since: z.string(),
    deadlineAt: z.string().optional(),
  })
  .meta({ id: 'ClaraHarnessLifecycle' })

export type ClaraHarnessLifecycle = z.infer<typeof claraHarnessLifecycleSchema>

/** A paired harness connection exposed to the browser for project setup. */
export const claraHarnessConnectionSchema = z.object({
  /** The device this harness runs on, shared by every harness there. */
  hostID: z.string().optional(),
  harnessID: z.string(),
  kind: z.string(),
  label: z.string(),
  online: z.boolean(),
  /** Request-aware lifecycle, for adapters the hub can start and stop. */
  lifecycle: claraHarnessLifecycleSchema.optional(),
  capabilities: z.record(z.string(), z.unknown()),
  host: claraHarnessHostSchema.optional(),
  /** How the adapter reaches the hub; absent when an older hub omits it. */
  transport: claraHarnessTransportSchema.optional(),
  /** The harness version the adapter reports, when it has reported one. */
  harnessVersion: z.string().optional(),
  /** The harness protocol the adapter reports, when it has reported one. */
  protocolVersion: z.number().optional(),
  /**
   * The harness protocol this hub requires. Optional so a newer web client can
   * still talk to an older hub; the current hub always sends it.
   */
  requiredProtocolVersion: z.number().optional(),
  /**
   * True when the adapter reports an older protocol. Optional for the same
   * reason: an older hub does not know the field, and the web treats absence as
   * "not known to be outdated".
   */
  outdated: z.boolean().optional(),
  /**
   * Whether an offline adapter should raise a warning. Optional so a newer web
   * client can still talk to an older hub; absence means "warn when offline".
   */
  notifyWhenOffline: z.boolean().optional(),
  /**
   * Whether the connected adapter's harness answered its health check. Absent
   * while the adapter is offline or an older hub does not report reachability.
   */
  harnessReachable: z.boolean().optional(),
  /** The adapter's last harness health error, when the harness is unreachable. */
  harnessError: z.string().optional(),
  /** When the adapter last checked the harness. */
  harnessCheckedAt: z.string().optional(),
})

export const claraHarnessConnectionListSchema = z.array(claraHarnessConnectionSchema)

export type ClaraHarnessConnection = z.infer<typeof claraHarnessConnectionSchema>
