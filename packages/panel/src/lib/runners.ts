import type { ClaraRunnerEngine } from '@clara/api-contract'
import { formatRelative, formatTimestamp } from './format.ts'

type RunnerTone = 'success' | 'warning'

export function runnerEngineState(engine: ClaraRunnerEngine): {
  label: string
  tone: RunnerTone
} {
  return engine.reachable
    ? { label: 'Reachable', tone: 'success' }
    : { label: 'Unreachable', tone: 'warning' }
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

/**
 * A past moment both ways: how long ago, then the local date and time. The page
 * clock can trail the machine that reported it, so it never reads as future.
 */
export function formatEpoch(ms: number, now: number): string {
  const value = epochTime(ms)
  return value ? `${formatRelative(value, Math.max(now, ms))} (${formatTimestamp(value)})` : '—'
}
