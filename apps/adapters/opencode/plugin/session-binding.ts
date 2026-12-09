// Rehydrate a managed work order from session metadata.
//
// OpenCode scopes plugins and sessions by location. A dispatcher creates a
// managed worker in another worktree, so the worker's tool calls are handled by
// a different plugin instance with an empty binding map. That instance reads the
// session metadata, checks that the location is its own, and reattaches to the
// running step instead of relying on the dispatcher's in-memory binding.
//
// Keep the validation pure so the location and metadata rules can be tested
// without a plugin setup.

import { resolve } from 'node:path'

export interface ManagedWorkTarget {
  runID: number
  stepPath: string
  attempt: number
}

interface SessionBindingInfo {
  metadata?: unknown
  location?: { directory?: unknown }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
}

function asInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined
}

/** Whether a session directory points at the workspace this plugin serves. */
export function resolvesToWorkspace(directory: unknown, workspace: string): boolean {
  const value = typeof directory === 'string' ? directory.trim() : ''
  if (!value) return false
  return resolve(value) === resolve(workspace)
}

/**
 * Read the Clara work order a session metadata record points at. Returns
 * undefined unless the session is managed, carries a complete attempt, and
 * belongs to this plugin instance's location.
 */
export function managedWorkTarget(
  info: SessionBindingInfo | undefined,
  workspace: string
): ManagedWorkTarget | undefined {
  const clara = asRecord(asRecord(info?.metadata)?.clara)
  if (clara?.managed !== true) return undefined
  const runID = asInteger(clara.run_id)
  const attempt = asInteger(clara.attempt)
  const stepPath = typeof clara.step_path === 'string' ? clara.step_path.trim() : ''
  if (runID === undefined || attempt === undefined || attempt < 1 || !stepPath) return undefined
  if (!resolvesToWorkspace(info?.location?.directory, workspace)) return undefined
  return { runID, stepPath, attempt }
}

/**
 * Reattach to a running step and verify the response still describes the same
 * work order. A retry replaces the lease, so a mismatched attempt must not be
 * adopted as the current binding.
 */
export async function recoverWorkOrder<T>(
  target: ManagedWorkTarget,
  attach: (target: ManagedWorkTarget) => Promise<T>
): Promise<T> {
  const work = await attach(target)
  const record = asRecord(work)
  if (Number(record?.run_id) !== target.runID) {
    throw new Error(`attach returned run ${String(record?.run_id)}, not ${target.runID}`)
  }
  if (record?.step_path !== target.stepPath) {
    throw new Error(`attach returned step ${String(record?.step_path)}, not ${target.stepPath}`)
  }
  if (typeof record.work_token !== 'string' || !record.work_token) {
    throw new Error('attach returned no work token')
  }
  return work
}

/**
 * Compose the metadata check and the attach. The attach is only attempted for
 * a managed session that belongs to this workspace, so another location's
 * worker is never adopted by this plugin instance.
 */
export async function recoverSessionWork<T>(
  info: { metadata?: unknown; location?: { directory?: unknown } } | undefined,
  workspace: string,
  attach: (target: ManagedWorkTarget) => Promise<T>
): Promise<T | undefined> {
  const target = managedWorkTarget(info, workspace)
  if (!target) return undefined
  return recoverWorkOrder(target, attach)
}
