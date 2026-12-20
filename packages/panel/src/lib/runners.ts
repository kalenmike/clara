import type {
  ClaraRunnerAction,
  ClaraRunnerLogsResponse,
  ClaraRunnerReport,
} from '@clara/api-contract'
import { getPanelHubClient } from './hub-api.ts'

type RunnerTone = 'success' | 'warning' | 'neutral'

export function runnerEngineState(report: ClaraRunnerReport): {
  label: string
  tone: RunnerTone
} {
  return report.engine.reachable
    ? { label: 'Reachable', tone: 'success' }
    : { label: 'Unreachable', tone: 'warning' }
}

export function runnerHubState(report: ClaraRunnerReport): {
  label: string
  tone: RunnerTone
} {
  return report.hub.enabled
    ? { label: 'Enabled', tone: 'success' }
    : { label: 'Disabled', tone: 'neutral' }
}

export function runnerWorkspacePaths(
  workspaces: readonly { readonly path: string }[] | undefined
): string[] {
  return (workspaces ?? []).map((workspace) => workspace.path)
}

export function uniqueWorkspacePaths(...lists: readonly (readonly string[])[]): string[] {
  const paths: string[] = []
  const seen = new Set<string>()
  for (const list of lists) {
    for (const path of list) {
      if (!path || seen.has(path)) continue
      seen.add(path)
      paths.push(path)
    }
  }
  return paths
}

export function epochTime(ms: number | undefined): string | undefined {
  if (ms === undefined || !Number.isFinite(ms)) return undefined
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return undefined
  return date.toISOString()
}

export async function fetchRunnerStatus(
  options: { workspace?: string; signal?: AbortSignal } = {}
): Promise<ClaraRunnerReport> {
  return getPanelHubClient().runners.status(
    options.workspace ? { workspace: options.workspace } : undefined,
    options.signal ? { signal: options.signal } : undefined
  )
}

export async function runRunnerAction(
  action: ClaraRunnerAction,
  workspace?: string
): Promise<ClaraRunnerReport> {
  return getPanelHubClient().runners.action({
    action,
    ...(workspace ? { workspace } : {}),
  })
}

export async function fetchRunnerLogs(
  tail = 200,
  options: { signal?: AbortSignal } = {}
): Promise<ClaraRunnerLogsResponse> {
  return getPanelHubClient().runners.logs(
    { tail },
    options.signal ? { signal: options.signal } : undefined
  )
}
