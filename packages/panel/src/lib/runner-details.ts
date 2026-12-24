import type {
  ClaraHarnessRunnerDetails,
  ClaraHarnessRunnerStatus,
  ClaraRunnerLogsResponse,
  ClaraRunnerReport,
} from '@clara/api-contract'
import { deviceRunnerTargets } from './device-runner.ts'
import type { HarnessDevice } from './harness-devices.ts'
import { getPanelHubClient } from './hub-api.ts'
import { OnDemandCache } from './on-demand-cache.ts'

const FRESH_MS = 5 * 60_000
const LOG_TAIL = 200

/** One runner report for the modal, whichever side of the machine sent it. */
export type RunnerDetails = Pick<ClaraHarnessRunnerDetails, 'engine' | 'device' | 'runners'> & {
  /** Hub control state; present only for the runner on the hub's own device. */
  hub?: ClaraRunnerReport['hub']
  managers?: ClaraRunnerReport['managers']
}

/** Who answers for a device's runner: the hub itself, or one online adapter. */
export type RunnerSource = { type: 'hub'; hostname?: string } | { type: 'adapter'; id: string }

export type RunnerCaches = {
  details: OnDemandCache<RunnerDetails>
  logs: OnDemandCache<ClaraRunnerLogsResponse>
}

export function createRunnerCaches(): RunnerCaches {
  return { details: new OnDemandCache(FRESH_MS), logs: new OnDemandCache(FRESH_MS) }
}

export function runnerSource(device: HarnessDevice): RunnerSource | undefined {
  if (device.hub) {
    return { type: 'hub', ...(device.hub.hostname ? { hostname: device.hub.hostname } : {}) }
  }
  const target = deviceRunnerTargets(device)[0]
  return target ? { type: 'adapter', id: target.id } : undefined
}

export async function fetchRunnerDetails(source: RunnerSource): Promise<RunnerDetails> {
  const client = getPanelHubClient()
  return source.type === 'hub'
    ? hubRunnerDetails(await client.runners.status(), source.hostname)
    : client.harness.runnerDetails({ id: source.id })
}

export async function stopRunnerWorkspace(
  source: RunnerSource,
  workspace: string
): Promise<RunnerDetails> {
  const client = getPanelHubClient()
  return source.type === 'hub'
    ? hubRunnerDetails(await client.runners.action({ action: 'stop', workspace }), source.hostname)
    : client.harness.stopRunnerWorkspace({ id: source.id, workspace })
}

export async function fetchRunnerLogs(source: RunnerSource): Promise<ClaraRunnerLogsResponse> {
  const client = getPanelHubClient()
  return source.type === 'hub'
    ? client.runners.logs({ tail: LOG_TAIL })
    : client.harness.runnerLogs({ id: source.id, tail: LOG_TAIL })
}

/** Keep only this machine's registrations; the engine lists every device. */
export function hubRunnerDetails(report: ClaraRunnerReport, hostname?: string): RunnerDetails {
  return {
    engine: report.engine,
    device: report.device,
    runners: hostname
      ? report.runners.filter((runner) => runner.machine === hostname)
      : report.runners,
    hub: report.hub,
    managers: report.managers,
  }
}

/** The card status read from details, for a hub with no online adapter. */
export function runnerDetailsStatus(details: RunnerDetails): ClaraHarnessRunnerStatus {
  const { managed, lock, desired, consumers } = details.device
  const enabled = details.hub?.enabled ?? consumers.length > 0
  return {
    state: managed ? 'running' : enabled ? 'idle' : 'stopped',
    enabled,
    ...(managed ? { pid: managed.pid, startedAt: managed.startedAt } : {}),
    workspaces: desired.map((workspace) => workspace.path),
    consumers: consumers.length,
    ...(lock ? { owner: lock.adapter || lock.owner } : {}),
  }
}

/** The terminal command that undoes a workspace stop on this device. */
export function resumeWorkspaceCommand(device: HarnessDevice, path: string): string {
  const command = device.hub
    ? 'clara runners start'
    : `clara-adapter-${device.harnesses[0]?.kind ?? '<kind>'} runner start`
  return `${command} --workspace ${path}`
}
