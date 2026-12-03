import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { deviceDisabledPath, deviceManagedPidPath, readJson, writeJsonAtomic } from './paths.ts'
import type { DeviceRunnerWorkspace, ManagedRunner, RunnerConsumer } from './types.ts'

export function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && !!item)
}

/** Validate a workspace list on read; malformed entries are dropped. */
export function parseRunnerWorkspaces(value: unknown): DeviceRunnerWorkspace[] {
  const wrapped = value as { workspaces?: unknown } | null | undefined
  const list = Array.isArray(value) ? value : (wrapped?.workspaces ?? [])
  if (!Array.isArray(list)) return []
  return list.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const entry = item as { path?: unknown; concurrency?: unknown; labels?: unknown }
    if (typeof entry.path !== 'string' || !entry.path.trim()) return []
    const concurrency =
      typeof entry.concurrency === 'number' &&
      Number.isInteger(entry.concurrency) &&
      entry.concurrency > 0
        ? entry.concurrency
        : undefined
    const labels = parseStringArray(entry.labels).filter((label) => !!label.trim())
    return [
      {
        path: entry.path,
        ...(concurrency !== undefined ? { concurrency } : {}),
        ...(labels.length ? { labels } : {}),
      },
    ]
  })
}

/** Device-disabled workspace paths, stored sorted and de-duplicated. */
export function readDisabled(env: NodeJS.ProcessEnv = process.env): string[] {
  const parsed = readJson(deviceDisabledPath(env))
  const value = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? (parsed as { disabled?: unknown }).disabled
      : undefined
  return normalizePaths(parseStringArray(value))
}

export function writeDisabled(env: NodeJS.ProcessEnv, paths: readonly string[]): void {
  writeJsonAtomic(deviceDisabledPath(env), {
    disabled: normalizePaths(paths),
    updatedAt: Date.now(),
  })
}

function normalizePaths(paths: readonly string[]): string[] {
  return [...new Set(paths.filter((path) => !!path.trim()))].sort((a, b) => a.localeCompare(b))
}

/**
 * Merge every live consumer into one deterministic workspace list.
 *
 * The path is normalized, labels are unioned and sorted (consumer labels apply
 * to every workspace that consumer contributes), and concurrency is the
 * largest explicit value. Disabled paths win over consumers and duplicate
 * paths merge identically regardless of consumer order.
 */
export function mergeRunnerDesired(
  consumers: readonly RunnerConsumer[],
  disabled: readonly string[] = []
): DeviceRunnerWorkspace[] {
  const off = new Set(disabled.map((path) => resolve(path)))
  const merged = new Map<string, { path: string; labels: Set<string>; concurrency?: number }>()

  for (const consumer of consumers) {
    for (const workspace of consumer.workspaces) {
      const path = resolve(workspace.path)
      if (off.has(path)) continue
      let entry = merged.get(path)
      if (!entry) {
        entry = { path, labels: new Set() }
        merged.set(path, entry)
      }
      for (const label of consumer.labels) {
        if (label) entry.labels.add(label)
      }
      for (const label of workspace.labels ?? []) {
        if (label) entry.labels.add(label)
      }
      if (workspace.concurrency !== undefined && workspace.concurrency > 0) {
        entry.concurrency = Math.max(entry.concurrency ?? 0, workspace.concurrency)
      }
    }
  }

  return [...merged.values()]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((entry) => ({
      path: entry.path,
      ...(entry.concurrency !== undefined ? { concurrency: entry.concurrency } : {}),
      ...(entry.labels.size ? { labels: [...entry.labels].sort() } : {}),
    }))
}

/** The runner child recorded for this device, if any. */
export function readManagedRunner(env: NodeJS.ProcessEnv = process.env): ManagedRunner | undefined {
  const parsed = readJson(deviceManagedPidPath(env))
  if (!parsed || typeof parsed !== 'object') return undefined
  const entry = parsed as { pid?: unknown; workspaces?: unknown; startedAt?: unknown }
  if (typeof entry.pid !== 'number' || !Number.isInteger(entry.pid) || entry.pid <= 0) {
    return undefined
  }
  return {
    pid: entry.pid,
    workspaces: parseStringArray(entry.workspaces),
    startedAt: typeof entry.startedAt === 'number' ? entry.startedAt : 0,
  }
}

export function writeManagedRunner(env: NodeJS.ProcessEnv, runner: ManagedRunner): void {
  writeJsonAtomic(deviceManagedPidPath(env), runner)
}

/** Remove `runner.pid` only when it still points at `pid`. */
export function removeManagedRunner(env: NodeJS.ProcessEnv, pid: number): void {
  if (readManagedRunner(env)?.pid !== pid) return
  rmSync(deviceManagedPidPath(env), { force: true })
}
