import { z } from 'zod'
import { claraHubOrchestrationControlSchema } from './hub-status.ts'

export const claraOrchestrationUpdateSchema = z
  .strictObject({ enabled: z.boolean() })
  .meta({ id: 'ClaraOrchestrationUpdate' })

export type ClaraOrchestrationUpdate = z.infer<typeof claraOrchestrationUpdateSchema>

export const claraOrchestrationResponseSchema = z
  .object({ orchestration: claraHubOrchestrationControlSchema })
  .meta({ id: 'ClaraOrchestrationResponse' })

export type ClaraOrchestrationResponse = z.infer<typeof claraOrchestrationResponseSchema>

const serviceNameSchema = z.enum(['hub', 'panel', 'engine', 'web', 'lab', 'voice'])
const serviceStateSchema = z.enum(['running', 'starting', 'stopped', 'degraded', 'failed'])

export const claraServiceSnapshotSchema = z
  .object({
    name: serviceNameSchema,
    desired: z.boolean(),
    observed: serviceStateSchema,
    state: serviceStateSchema,
    reachable: z.boolean(),
    url: z.string(),
    port: z.number().int(),
    pid: z.number().int().nullable(),
    uptimeMs: z.number().optional(),
    restarts: z.number(),
    managed: z.boolean(),
    protocol: z.number().optional(),
    expectedProtocol: z.number().optional(),
    bindHost: z.string().optional(),
    wildcardBind: z.boolean().optional(),
    version: z.string().optional(),
    actualVersion: z.string().optional(),
    expectedVersion: z.string().optional(),
    drift: z.boolean().optional(),
  })
  .meta({ id: 'ClaraServiceSnapshot' })

export type ClaraServiceSnapshot = z.infer<typeof claraServiceSnapshotSchema>

export const claraServicesResponseSchema = z
  .object({
    schemaVersion: z.literal(1),
    generatedAt: z.string(),
    version: z.string(),
    role: z.enum(['hub', 'adapter', 'unconfigured']),
    hub: claraServiceSnapshotSchema,
    services: z.array(claraServiceSnapshotSchema),
  })
  .meta({ id: 'ClaraServicesResponse' })

export type ClaraServicesResponse = z.infer<typeof claraServicesResponseSchema>

export const claraServiceActionSchema = z.enum(['start', 'stop', 'restart'])

export type ClaraServiceAction = z.infer<typeof claraServiceActionSchema>

export const claraServiceLogsResponseSchema = z
  .object({
    name: serviceNameSchema,
    path: z.string(),
    lines: z.array(z.string()),
    truncated: z.boolean(),
  })
  .meta({ id: 'ClaraServiceLogsResponse' })

export type ClaraServiceLogsResponse = z.infer<typeof claraServiceLogsResponseSchema>

export const claraInterfaceKindSchema = z.enum(['desktop', 'tui'])

export type ClaraInterfaceKind = z.infer<typeof claraInterfaceKindSchema>

export const claraInterfaceStatusSchema = z
  .object({
    kind: claraInterfaceKindSchema,
    installed: z.boolean(),
    version: z.string().optional(),
    platform: z.string().optional(),
    path: z.string().optional(),
    link: z.string().optional(),
    installedAt: z.string().optional(),
    registryId: z.string().optional(),
    registryUrl: z.string().optional(),
  })
  .meta({ id: 'ClaraInterfaceStatus' })

export type ClaraInterfaceStatus = z.infer<typeof claraInterfaceStatusSchema>

export const claraInterfacesResponseSchema = z
  .object({
    interfaces: z.array(claraInterfaceStatusSchema),
  })
  .meta({ id: 'ClaraInterfacesResponse' })

export type ClaraInterfacesResponse = z.infer<typeof claraInterfacesResponseSchema>

export const claraInterfaceActionSchema = z.enum(['install', 'upgrade', 'uninstall'])

export type ClaraInterfaceAction = z.infer<typeof claraInterfaceActionSchema>

export const claraInterfaceMutationRequestSchema = z
  .strictObject({
    registryId: z.string().trim().min(1).max(32).optional(),
    baseUrl: z.string().trim().min(1).max(2_048).optional(),
    version: z.string().trim().min(1).max(128).optional(),
    target: z.string().trim().min(1).max(128).optional(),
    binDir: z.string().trim().min(1).max(2_048).optional(),
    optional: z.boolean().optional(),
    purge: z.boolean().optional(),
  })
  .meta({ id: 'ClaraInterfaceMutationRequest' })

export type ClaraInterfaceMutationRequest = z.infer<typeof claraInterfaceMutationRequestSchema>

export const claraInterfaceMutationResponseSchema = z
  .object({
    kind: claraInterfaceKindSchema,
    action: claraInterfaceActionSchema,
    interfaces: z.array(claraInterfaceStatusSchema),
  })
  .meta({ id: 'ClaraInterfaceMutationResponse' })

export type ClaraInterfaceMutationResponse = z.infer<typeof claraInterfaceMutationResponseSchema>

export const claraHostAdapterActionSchema = z.enum(['start', 'stop'])

export type ClaraHostAdapterAction = z.infer<typeof claraHostAdapterActionSchema>

export const claraHostAdapterActionResponseSchema = z
  .object({ ok: z.literal(true) })
  .meta({ id: 'ClaraHostAdapterActionResponse' })

export type ClaraHostAdapterActionResponse = z.infer<typeof claraHostAdapterActionResponseSchema>

const runnerWorkspaceSchema = z
  .object({
    path: z.string(),
    concurrency: z.number().optional(),
    labels: z.array(z.string()).optional(),
  })
  .catchall(z.unknown())

export const claraRunnerWorkspaceSchema = runnerWorkspaceSchema

export const claraRunnerSnapshotSchema = z
  .object({
    id: z.string(),
    runnerId: z.string(),
    harness: z.string(),
    /** Null when the runner registered without one, as adapter runners can. */
    machine: z.string().nullable(),
    workspace: z.string(),
    platform: z.string().nullable(),
    version: z.string().nullable(),
    labels: z.array(z.string()),
    capabilities: z.array(z.string()),
    ageMs: z.number(),
    uptimeMs: z.number().nullable(),
    live: z.boolean(),
  })
  .catchall(z.unknown())
  .meta({ id: 'ClaraRunnerSnapshot' })

export type ClaraRunnerSnapshot = z.infer<typeof claraRunnerSnapshotSchema>

export const claraRunnerConsumerSchema = z
  .object({
    id: z.string(),
    kind: z.enum(['hub', 'adapter']),
    name: z.string().optional(),
    pid: z.number().int(),
    machine: z.string(),
    workspaces: z.array(claraRunnerWorkspaceSchema),
    labels: z.array(z.string()),
    capabilities: z.array(z.string()),
    updatedAt: z.number(),
  })
  .catchall(z.unknown())
  .meta({ id: 'ClaraRunnerConsumer' })

export type ClaraRunnerConsumer = z.infer<typeof claraRunnerConsumerSchema>

/** The engine endpoint one machine's runner resolves, and whether it answers. */
export const claraRunnerEngineSchema = z.object({
  url: z.string(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  /**
   * How the machine found the URL: an environment override, a direct engine
   * address, the local gateway that proxies through the hub, or the default.
   */
  route: z.enum(['override', 'direct', 'proxy', 'default']).optional(),
})

export type ClaraRunnerEngine = z.infer<typeof claraRunnerEngineSchema>

/** The machine-wide runner child and every consumer that asks for it. */
export const claraRunnerDeviceSchema = z.object({
  managed: z
    .object({
      pid: z.number().int(),
      startedAt: z.number(),
      workspaces: z.array(z.string()),
    })
    .nullable(),
  lock: z
    .object({
      pid: z.number().int(),
      owner: z.string(),
      adapter: z.string(),
      childPid: z.number().int().optional(),
      startedAt: z.number(),
      heartbeatAt: z.number(),
    })
    .nullable(),
  consumers: z.array(claraRunnerConsumerSchema),
  desired: z.array(claraRunnerWorkspaceSchema),
  disabled: z.array(z.string()),
  log: z.string(),
})

export type ClaraRunnerDevice = z.infer<typeof claraRunnerDeviceSchema>

export const claraRunnerReportSchema = z
  .object({
    engine: claraRunnerEngineSchema,
    workspace: z.string().optional(),
    hub: z.object({
      enabled: z.boolean(),
      base: z.string(),
      wanted: z.array(claraRunnerWorkspaceSchema),
    }),
    managers: z.object({
      supervisorPid: z.number().int().nullable(),
      managerPid: z.number().int().nullable(),
    }),
    device: claraRunnerDeviceSchema,
    runners: z.array(claraRunnerSnapshotSchema),
  })
  .meta({ id: 'ClaraRunnerReport' })

export type ClaraRunnerReport = z.infer<typeof claraRunnerReportSchema>

export const claraRunnerActionSchema = z.enum(['start', 'stop', 'restart'])

export type ClaraRunnerAction = z.infer<typeof claraRunnerActionSchema>

export const claraRunnerActionRequestSchema = z
  .strictObject({
    workspace: z.string().trim().min(1).max(4_096).optional(),
  })
  .meta({ id: 'ClaraRunnerActionRequest' })

export type ClaraRunnerActionRequest = z.infer<typeof claraRunnerActionRequestSchema>

export const claraRunnerLogsResponseSchema = z
  .object({
    path: z.string(),
    lines: z.array(z.string()),
    truncated: z.boolean(),
  })
  .meta({ id: 'ClaraRunnerLogsResponse' })

export type ClaraRunnerLogsResponse = z.infer<typeof claraRunnerLogsResponseSchema>
