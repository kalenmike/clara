import { hostname as osHostname } from 'node:os'
import {
  deviceLogPath,
  isAlive,
  liveConsumers,
  readDeviceLock,
  readDisabled,
  readManagedRunner,
} from '@clara/runner'
import { readPairedAdapters } from '@clara/hub-server/status'
import { PROTOCOL_VERSION } from '@clara/shared-types/protocol'
import { resolvePaths, type ClaraPaths } from '../paths.ts'
import { resolvePorts, type Ports } from '../ports.ts'
import { readComposition, serviceDesired } from '../lifecycle/composition.ts'
import { isAdapterKind } from '../adapters/registry.ts'
import { adapterListReport } from '../commands/adapter-list.ts'
import {
  adapterStatusRows,
  deviceStatusRows,
  type LocalDeviceStatus,
} from '../commands/status-extras.ts'
import { adapterHubLinks } from '../adapters/hubs.ts'
import { readHubRunnerControl } from '../runner/hub-control.ts'
import { statusStack } from '../service/lifecycle.ts'
import { START_ORDER } from '../service/specs.ts'
import { detectRole } from '../state/role.ts'
import { engineRunnerReport } from '../state/runner.ts'
import { version } from '../version.ts'
import { fetchClientStatusReport } from './client-status.ts'
import { buildStatusSnapshot, type StatusSnapshot } from './snapshot.ts'

export type CollectStatusOptions = {
  paths?: ClaraPaths
  ports?: Ports
  env?: NodeJS.ProcessEnv
  now?: number
  expectedVersion?: string
}

function localDeviceStatus(
  engineReachable: boolean,
  hubEnabled: boolean,
  env: NodeJS.ProcessEnv = process.env
): LocalDeviceStatus {
  const managed = readManagedRunner(env)
  return {
    host: osHostname(),
    ...(managed && isAlive(managed.pid)
      ? {
          managed: {
            pid: managed.pid,
            startedAt: managed.startedAt,
            workspaces: managed.workspaces,
          },
        }
      : {}),
    consumers: liveConsumers(env),
    hubEnabled,
    engineReachable,
  }
}

/**
 * Collect every status resource once, then build the shared snapshot used by
 * the overview, detailed tables, and every status `--json` output.
 */
export async function collectStatusSnapshot(
  options: CollectStatusOptions = {}
): Promise<StatusSnapshot> {
  const env = options.env ?? process.env
  const paths = options.paths ?? resolvePaths(env)
  const ports = options.ports ?? resolvePorts(env)
  const now = options.now ?? Date.now()
  const commandVersion = options.expectedVersion ?? version()
  const role = detectRole(paths)
  const composition = readComposition(paths, env)

  const serviceReport = await statusStack(paths, ports, START_ORDER)
  const serviceSeeds = serviceReport.services.map((service) => ({
    name: service.name,
    desired: serviceDesired(composition, service.name),
    state: service.state,
    url: service.url,
    port: service.port,
    pid: service.pid,
    ...(service.uptimeMs !== undefined ? { uptimeMs: service.uptimeMs } : {}),
    restarts: service.restarts,
    managed: service.managed,
    ...(service.protocol !== undefined ? { protocol: service.protocol } : {}),
    expectedProtocol: PROTOCOL_VERSION,
    ...(service.bindHost !== undefined ? { bindHost: service.bindHost } : {}),
    ...(service.wildcardBind ? { wildcardBind: true } : {}),
    ...(service.version !== undefined ? { version: service.version } : {}),
  }))

  const localAdapters = adapterListReport(paths)
  const pairedAdapters = readPairedAdapters(paths.dataDir, env)
  const host = osHostname()
  const adapterSeeds = adapterStatusRows(localAdapters, pairedAdapters, host, now).map((row) => ({
    key: row.key,
    kind: row.kind,
    device: row.device,
    runtime: row.runtime,
    state: row.state,
    running: row.running,
    desired: isAdapterKind(row.kind) ? composition.adapters[row.kind] : false,
    platform: row.platform,
    ...(row.pid !== undefined ? { pid: row.pid } : {}),
    ...(row.uptimeMs !== undefined ? { uptimeMs: row.uptimeMs } : {}),
    ...(row.protocolVersion !== undefined ? { protocolVersion: row.protocolVersion } : {}),
    outdated: row.outdated === true,
    version: row.version,
    ...(row.expectedVersion !== undefined ? { expectedVersion: row.expectedVersion } : {}),
  }))

  const hub = serviceSeeds.find((service) => service.name === 'hub')
  const [engineRunners, clients] = await Promise.all([
    engineRunnerReport(),
    fetchClientStatusReport({
      env,
      hubReachable: hub?.state === 'running',
      now,
    }),
  ])
  const runnerControl = readHubRunnerControl(paths, env)
  const local = localDeviceStatus(engineRunners.reachable, runnerControl.enabled, env)
  const deviceSeeds = deviceStatusRows(engineRunners, pairedAdapters, local, now).map((row) => ({
    key: row.key,
    device: row.device,
    runtime: row.runtime,
    ...(row.runner !== undefined ? { runner: row.runner } : {}),
    connected: row.connected,
    ...(row.workspaces !== undefined ? { workspaces: row.workspaces } : {}),
    ...(row.platform !== undefined ? { platform: row.platform } : {}),
    ...(row.pid !== undefined ? { pid: row.pid } : {}),
    ...(row.uptimeMs !== undefined ? { uptimeMs: row.uptimeMs } : {}),
    ...(row.version !== undefined ? { version: row.version } : {}),
  }))

  const managed = readManagedRunner(env)
  return buildStatusSnapshot({
    version: commandVersion,
    generatedAt: new Date(now).toISOString(),
    role,
    services: serviceSeeds,
    devices: deviceSeeds,
    adapters: adapterSeeds,
    hubs: adapterHubLinks(localAdapters),
    pairedAdapters,
    clients,
    engineRunners,
    consumers: liveConsumers(env),
    device: {
      managed: managed ?? null,
      lock: readDeviceLock(env) ?? null,
      disabled: readDisabled(env),
      log: deviceLogPath(env),
    },
    runnerControl,
  })
}
