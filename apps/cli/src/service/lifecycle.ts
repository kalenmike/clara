import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { resolvePaths, serviceLogPath, type ClaraPaths } from '../paths.ts'
import type { Ports, ServiceName } from '../ports.ts'
import { selfCommand } from '../self.ts'
import { liveServicesState, processAlive, type ServicesState } from '../state/services.ts'
import { desiredServices, readComposition } from '../lifecycle/composition.ts'
import { probe, waitFor } from './probe.ts'
import { preferredEndpoint } from './endpoint.ts'
import { isServiceName, probeExpectation, SPECS, START_ORDER, ordered } from './specs.ts'
import { clearStaleStack } from './stop.ts'
import type { LifecycleItemResult } from '../lifecycle/result.ts'
import { version } from '../version.ts'

export type ServiceStatus = {
  name: ServiceName
  state: 'running' | 'starting' | 'stopped' | 'degraded' | 'failed'
  pid: number | null
  url: string
  port: number
  uptimeMs?: number
  restarts: number
  managed: boolean
  /** Version the running service reports for itself. */
  version?: string
  /** Wire protocol the running service reports for itself. */
  protocol?: number
  /** Address the service bound, when it reports one. */
  bindHost?: string
  /** True when the endpoint was rewritten from a wildcard bind. */
  wildcardBind?: boolean
}

export type StatusReport = {
  version: string
  services: ServiceStatus[]
  supervisorPid: number | null
}

const START_TIMEOUT_MS = 90_000

/**
 * Services desired by the persisted composition. Hub is always required; a
 * fresh composition leaves every optional service off.
 */
export function defaultServices(
  paths: Pick<ClaraPaths, 'configDir'> = resolvePaths(),
  env: NodeJS.ProcessEnv = process.env
): ServiceName[] {
  return desiredServices(readComposition(paths, env))
}

export function resolveServices(values: readonly string[]): ServiceName[] {
  const names = values
    .flatMap((value) => value.split(',').map((item) => item.trim()))
    .filter((value): value is ServiceName => isServiceName(value))
  return ordered(names, START_ORDER)
}

export function liveState(paths: ClaraPaths): ServicesState | undefined {
  return liveServicesState(paths.stateFile)
}

export async function statusStack(
  paths: ClaraPaths,
  ports: Ports,
  services: readonly ServiceName[]
): Promise<StatusReport> {
  const state = liveState(paths)
  const statuses: ServiceStatus[] = []
  for (const name of services) {
    const spec = SPECS[name]
    const record = state?.services[name]
    const port = record?.port ?? spec.port(ports)
    const url = spec.url(ports)
    const pid = record?.pid ?? null
    const alive = processAlive(pid)
    const probeUrl = url
    const result = alive
      ? await probe(`${probeUrl}${spec.healthPath}`, probeExpectation(spec))
      : undefined
    const healthy = result?.ok === true
    const reported = healthy ? reportedService(result.body) : {}
    const endpoint = preferredEndpoint(probeUrl, reported.bindHost)
    const startedAt = record?.startedAt ? Date.parse(record.startedAt) : Number.NaN
    statuses.push({
      name,
      state: healthy
        ? 'running'
        : alive
          ? record?.state === 'starting'
            ? 'starting'
            : 'degraded'
          : record?.state === 'failed'
            ? 'failed'
            : 'stopped',
      pid,
      url: endpoint.url,
      port,
      ...(Number.isFinite(startedAt) && healthy ? { uptimeMs: Date.now() - startedAt } : {}),
      restarts: record?.restarts ?? 0,
      managed: Boolean(state),
      ...(reported.bindHost ? { bindHost: reported.bindHost } : {}),
      ...(endpoint.wildcard ? { wildcardBind: true } : {}),
      ...reported,
    })
  }

  return {
    version: version(),
    services: statuses,
    supervisorPid: state?.supervisor.pid ?? null,
  }
}

/** Read the optional identity fields a healthy service reports about itself. */
export function reportedService(body: Record<string, unknown> | undefined): {
  version?: string
  protocol?: number
  bindHost?: string
} {
  const version =
    typeof body?.version === 'string' && body.version.length > 0 ? body.version : undefined
  const protocol =
    typeof body?.protocol === 'number' && body.protocol > 0 ? body.protocol : undefined
  const host = typeof body?.host === 'string' ? body.host.trim() : ''
  const bindHost = typeof body?.bindHost === 'string' ? body.bindHost.trim() : ''
  const reportedHost = bindHost || host
  return {
    ...(version ? { version } : {}),
    ...(protocol ? { protocol } : {}),
    ...(reportedHost ? { bindHost: reportedHost } : {}),
  }
}

/**
 * How a supervisor is launched. A freshly installed binary replaces
 * `process.execPath`, which still points at the version the update ran from.
 */
export function supervisorInvocation(
  services: readonly ServiceName[],
  binary?: string
): { command: string; args: string[] } {
  const args = ['__supervise', `--services=${services.join(',')}`]
  return binary ? { command: binary, args } : selfCommand(args)
}

const EMBEDDED_ASSET_VARS = [
  'CLARA_PANEL_ASSETS_DIR',
  'CLARA_WEB_ASSETS_DIR',
  'CLARA_ENGINE_ASSETS_DIR',
] as const

/**
 * Environment for a new supervisor.
 *
 * A packaged command extracts its embedded panel, web, and engine assets into
 * the cache and exports those paths. Passing them to a supervisor from another
 * build makes the child serve the previous build's assets, because the child's
 * bootstrap treats an existing value as an override. Drop only paths under this
 * install's asset cache; a deliberate external override is preserved.
 */
export function supervisorEnv(
  paths: Pick<ClaraPaths, 'cacheDir'>,
  env: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const assetsRoot = join(paths.cacheDir, 'assets')
  const next = { ...env }
  for (const name of EMBEDDED_ASSET_VARS) {
    const value = next[name]?.trim()
    if (value && isUnder(assetsRoot, value)) delete next[name]
  }
  return next
}

function isUnder(root: string, value: string): boolean {
  const rel = relative(root, value)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export async function startStack(options: {
  paths: ClaraPaths
  ports: Ports
  services: readonly ServiceName[]
  foreground: boolean
  /** Spawn this binary instead of the running process. */
  binary?: string
  onProgress?: (message: string) => void
}): Promise<number> {
  const requested =
    options.services.length > 0 ? [...options.services] : defaultServices(options.paths)
  const names = ordered([...new Set<ServiceName>([...requested, 'hub'])], START_ORDER)
  const running = liveState(options.paths)
  if (running) {
    return 0
  }

  // An interrupted stop can leave services behind with no live supervisor.
  // Clean them up instead of starting a second stack on the same ports.
  const stale = await clearStaleStack(options.paths, { onProgress: options.onProgress })
  if (!stale.ok) {
    console.error(
      `Could not stop ${stale.survivors.join(', ')} from the previous stack; not starting another one.`
    )
    return 1
  }

  if (options.foreground) {
    if (options.binary) return runBinarySupervisor(options.binary, names, options.paths)
    const { runSupervisor } = await import('../supervisor/run.ts')
    return runSupervisor({
      services: names,
      paths: options.paths,
      ports: options.ports,
      convergeLocal: false,
    })
  }

  const invocation = supervisorInvocation(names, options.binary)
  const child = spawn(invocation.command, invocation.args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...supervisorEnv(options.paths), CLARA_SUPERVISE_EXPLICIT: '1' },
  })
  child.unref()

  const started = await waitFor(async () => {
    const state = liveState(options.paths)
    if (!state) return false
    return names.every((name) => {
      const record = state.services[name]
      if (!record) return false
      return (
        (record.state === 'running' && processAlive(record.pid)) ||
        record.state === 'failed' ||
        record.state === 'stopped'
      )
    })
  }, START_TIMEOUT_MS)
  if (!started) return 1
  const finalState = liveState(options.paths)
  return names.every((name) => finalState?.services[name]?.state === 'running') ? 0 : 1
}

export type RestartStackOptions = {
  binary?: string
  onFailure?: (failures: LifecycleItemResult[]) => void
}

export async function restartStack(
  paths: ClaraPaths,
  ports: Ports,
  options: RestartStackOptions | string = {}
): Promise<number> {
  const binary = typeof options === 'string' ? options : options.binary
  const onFailure = typeof options === 'string' ? undefined : options.onFailure
  const { restartAll } = await import('../lifecycle/index.ts')
  const result = await restartAll({
    paths,
    ports,
    ...(binary ? { binary } : {}),
  })
  if (result.code !== 0 || result.failures.length > 0) {
    onFailure?.(result.failures)
  }
  return result.code
}

/** Run another binary's supervisor in the foreground and mirror its exit code. */
function runBinarySupervisor(
  binary: string,
  services: readonly ServiceName[],
  paths: ClaraPaths
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, ['__supervise', `--services=${services.join(',')}`], {
      stdio: 'inherit',
      env: { ...supervisorEnv(paths), CLARA_SUPERVISE_EXPLICIT: '1' },
    })
    child.once('error', reject)
    child.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)))
  })
}

export function logTail(paths: ClaraPaths, service: ServiceName, lines = 20): string {
  const file = serviceLogPath(paths.dataDir, service)
  if (!existsSync(file)) return ''
  try {
    const text = readFileSync(file, 'utf8')
    return text
      .split('\n')
      .slice(-lines - 1)
      .join('\n')
      .trimEnd()
  } catch {
    return ''
  }
}
