import { z } from 'zod'
import { claraHarnessHostSchema } from './info.ts'
import { passthroughObject } from './schema.ts'
import { claraThreadSchema } from './threads.ts'

export const claraRunningToolKindSchema = z.enum(['command', 'tool']).meta({
  id: 'ClaraRunningToolKind',
})

export const claraRunningToolStatusSchema = z
  .enum(['starting', 'running', 'waiting'])
  .meta({ id: 'ClaraRunningToolStatus' })

/** Where a host resource measurement came from. */
export const claraHostResourceSourceSchema = z.enum(['host', 'cgroup']).meta({
  id: 'ClaraHostResourceSource',
})

export const claraHostCpuMetricsSchema = z
  .object({
    cores: z.number(),
    hostCores: z.number(),
    usagePercent: z.number().optional(),
    source: claraHostResourceSourceSchema,
    load1: z.number().optional(),
    load5: z.number().optional(),
    load15: z.number().optional(),
  })
  .meta({ id: 'ClaraHostCpuMetrics' })

export const claraHostMemoryMetricsSchema = z
  .object({
    totalBytes: z.number(),
    freeBytes: z.number(),
    usedPercent: z.number(),
    source: claraHostResourceSourceSchema,
    hostTotalBytes: z.number().optional(),
    processRssBytes: z.number().optional(),
  })
  .meta({ id: 'ClaraHostMemoryMetrics' })

export const claraHostDiskMetricsSchema = z
  .object({
    label: z.string(),
    path: z.string(),
    totalBytes: z.number(),
    freeBytes: z.number(),
    usedPercent: z.number(),
  })
  .meta({ id: 'ClaraHostDiskMetrics' })

/** A live resource sample from the machine, or container, running an adapter. */
export const claraHostResourceMetricsSchema = z
  .object({
    sampledAt: z.string(),
    platform: z.string(),
    arch: z.string(),
    cpu: claraHostCpuMetricsSchema,
    memory: claraHostMemoryMetricsSchema,
    disks: z.array(claraHostDiskMetricsSchema),
  })
  .meta({ id: 'ClaraHostResourceMetrics' })

/** The hub machine that served a Running response. */
export const claraRunningHubMachineSchema = z
  .object({
    hostname: z.string().optional(),
  })
  .meta({ id: 'ClaraRunningHubMachine' })

/** One paired harness and whether its running-tool snapshot succeeded. */
export const claraRunningHarnessSchema = passthroughObject({
  harnessID: z.string(),
  kind: z.string(),
  label: z.string(),
  /** Display summary kept for older clients; prefer `hostInfo`. */
  host: z.string().optional(),
  hostInfo: claraHarnessHostSchema.optional(),
  resources: claraHostResourceMetricsSchema.optional(),
  online: z.boolean(),
  ok: z.boolean(),
  createdAt: z.number(),
  code: z.string().optional(),
  message: z.string().optional(),
}).meta({ id: 'ClaraRunningHarness' })

/** One in-flight harness tool call, linked to the Thread that owns it. */
export const claraRunningToolSchema = passthroughObject({
  /** Tool call ID, or the harness task ID for background work. Unique within the Thread. */
  id: z.string(),
  harnessID: z.string(),
  thread: claraThreadSchema,
  name: z.string(),
  kind: claraRunningToolKindSchema,
  status: claraRunningToolStatusSchema,
  command: z.string().optional(),
  summary: z.string().optional(),
  startedAt: z.number(),
  updatedAt: z.number(),
  /** The call returned control to the model and keeps running in the background. */
  background: z.boolean().optional(),
  /** The tool call that started background work, when the harness reports it. */
  toolID: z.string().optional(),
}).meta({ id: 'ClaraRunningTool' })

/** One actively running Thread. Threads waiting on input or approval are omitted. */
export const claraRunningThreadSchema = passthroughObject({
  harnessID: z.string(),
  thread: claraThreadSchema,
}).meta({ id: 'ClaraRunningThread' })

export const claraRunningToolsResponseSchema = passthroughObject({
  data: z.array(claraRunningToolSchema),
  /** Omitted by older hubs that only report running tools. */
  threads: z.array(claraRunningThreadSchema).optional(),
  harnesses: z.array(claraRunningHarnessSchema),
  hubMachine: claraRunningHubMachineSchema.optional(),
}).meta({ id: 'ClaraRunningToolsResponse' })

export type ClaraRunningToolKind = z.infer<typeof claraRunningToolKindSchema>
export type ClaraRunningToolStatus = z.infer<typeof claraRunningToolStatusSchema>
export type ClaraHostResourceSource = z.infer<typeof claraHostResourceSourceSchema>
export type ClaraHostCpuMetrics = z.infer<typeof claraHostCpuMetricsSchema>
export type ClaraHostMemoryMetrics = z.infer<typeof claraHostMemoryMetricsSchema>
export type ClaraHostDiskMetrics = z.infer<typeof claraHostDiskMetricsSchema>
export type ClaraHostResourceMetrics = z.infer<typeof claraHostResourceMetricsSchema>
export type ClaraRunningHubMachine = z.infer<typeof claraRunningHubMachineSchema>
export type ClaraRunningHarness = z.infer<typeof claraRunningHarnessSchema>
export type ClaraRunningTool = z.infer<typeof claraRunningToolSchema>
export type ClaraRunningThread = z.infer<typeof claraRunningThreadSchema>
export type ClaraRunningToolsResponse = z.infer<typeof claraRunningToolsResponseSchema>
