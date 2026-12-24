/** Where a host resource measurement came from. */
export type HostResourceSource = 'host' | 'cgroup'

export type HostCpuMetrics = {
  /** Effective cores: the cgroup quota when one exists, otherwise host cores. */
  cores: number
  /** Logical cores the adapter machine exposes, regardless of a cgroup quota. */
  hostCores: number
  /** Utilization of the effective cores over the last sampling window. */
  usagePercent?: number
  source: HostResourceSource
  /** Unix host load averages; absent on Windows and when cgroup-scoped. */
  load1?: number
  load5?: number
  load15?: number
}

export type HostMemoryMetrics = {
  /** Effective memory limit, or host memory when no cgroup limit applies. */
  totalBytes: number
  freeBytes: number
  usedPercent: number
  source: HostResourceSource
  /** Host memory when a cgroup limit narrows the effective total. */
  hostTotalBytes?: number
  /** Resident memory of the adapter process itself. */
  processRssBytes?: number
}

export type HostDiskMetrics = {
  /** Which adapter directory the filesystem serves. */
  label: string
  path: string
  totalBytes: number
  freeBytes: number
  usedPercent: number
}

/** A container runtime an adapter can recognize from inside its own process. */
export type HarnessContainerRuntime = 'docker' | 'podman' | 'kubernetes' | 'other'

/** How Clara installed an adapter; recorded by the hub that issued the pairing. */
export type HarnessInstallMethod = 'local' | 'ssh' | 'docker'

/**
 * The adapter's own description of where it runs. It is a display hint, not a
 * hardware fingerprint: the hostname is the OS or container hostname, and the
 * container flag only says that the process is containerized.
 */
export type AdapterHostIdentity = {
  /**
   * A random ID every adapter of one user on one machine shares. Absent from
   * adapters that predate it; `resolveHostIDs` falls back to the hostname.
   */
  deviceID?: string
  /** Operating system hostname, or the container hostname when containerized. */
  hostname?: string
  platform?: string
  arch?: string
  /** Present when the adapter process runs inside a container. */
  container?: {
    runtime?: HarnessContainerRuntime
  }
}

/**
 * The persisted host view exposed to the panel and web client. `installMethod`
 * comes from the pairing that enrolled the adapter, not from the adapter
 * itself, so a report cannot claim a different install path.
 */
export type HarnessHost = AdapterHostIdentity & {
  installMethod?: HarnessInstallMethod
}

/** One line that tells identical harness kinds on different hosts apart. */
export function harnessHostSummary(host: HarnessHost | undefined): string | undefined {
  if (!host) return undefined
  const hostname = host.hostname?.trim()
  const suffix =
    host.installMethod === 'ssh' ? 'SSH' : host.installMethod === 'docker' ? 'Docker' : undefined
  const name = hostname || (host.container ? 'container' : undefined)
  if (!name) return suffix
  return suffix ? `${name} · ${suffix}` : name
}

/** Whether this adapter runs in a container, by its own report or its install. */
function containerized(host: HarnessHost): boolean {
  return Boolean(host.container) || host.installMethod === 'docker'
}

function hostnameKey(host: HarnessHost | undefined): string | undefined {
  const hostname = host?.hostname?.trim()
  return hostname ? `host:${hostname}:${host?.installMethod ?? 'local'}` : undefined
}

/**
 * Group adapters by the machine or container they run on, keyed by adapter.
 *
 * A reported device ID decides first. A container that mounts its host's Clara
 * config reads the same ID but sees other paths, so it stays separate. An
 * adapter without an ID joins the one identified device that shares its
 * hostname and install method, and otherwise groups by those two values. The
 * keys are for grouping only: they change when an adapter starts reporting an
 * ID, so never store one.
 */
export function resolveHostIDs(
  adapters: readonly { id: string; host?: HarnessHost }[]
): Map<string, string> {
  const result = new Map<string, string>()
  const identified = new Map<string, Set<string>>()
  for (const { id, host } of adapters) {
    const deviceID = host?.deviceID?.trim()
    if (!host || !deviceID) continue
    const key = containerized(host)
      ? `device:${deviceID}:${host.hostname?.trim() || 'container'}`
      : `device:${deviceID}`
    result.set(id, key)
    const name = hostnameKey(host)
    if (name) identified.set(name, (identified.get(name) ?? new Set()).add(key))
  }
  for (const { id, host } of adapters) {
    if (result.has(id)) continue
    const name = hostnameKey(host)
    const matches = name ? [...(identified.get(name) ?? [])] : []
    result.set(id, matches.length === 1 ? matches[0]! : (name ?? `harness:${id}`))
  }
  return result
}

/** A live resource sample from the machine, or container, running an adapter. */
export type HostResourceMetrics = {
  sampledAt: string
  platform: string
  arch: string
  cpu: HostCpuMetrics
  memory: HostMemoryMetrics
  disks: HostDiskMetrics[]
}
