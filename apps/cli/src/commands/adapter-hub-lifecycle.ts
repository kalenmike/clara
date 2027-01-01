import { hostname as osHostname } from 'node:os'
import { ClaraApiError, type ClaraClient } from '@clara/api-client'
import type { PanelHarnessLifecycle } from '@clara/shared-types'
import { optionalHubClient } from '../hub/api.ts'
import { normalizeAdapterLifecycle } from '../status/lifecycle-view.ts'

export type AdapterHubAction = 'start' | 'stop'

export const ADAPTER_ACTION_STATUS_TIMEOUT_MS = 2_000
export const ADAPTER_ACTION_POLL_MS = 250
export const ADAPTER_ACTION_TIMEOUT_MS = 65_000

export type AdapterLifecycleWaitOutcome =
  | { status: 'settled'; lifecycle: PanelHarnessLifecycle }
  | { status: 'error'; lifecycle: PanelHarnessLifecycle }
  | { status: 'timeout'; lifecycle?: PanelHarnessLifecycle; deadlineAt?: string }
  | { status: 'untracked' }
  | { status: 'read_failed'; error: unknown; lifecycle?: PanelHarnessLifecycle }

export type AdapterLifecycleWaitOptions = {
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  pollMs?: number
  timeoutMs?: number
}

/** The hub dispatches the local command with this guard to stop recursion. */
export function isAdapterActionDirectChild(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CLARA_ADAPTER_ACTION_DIRECT === '1'
}

/**
 * Resolve the hub for an adapter lifecycle action. The dispatched child and
 * host-action fallbacks run locally; only a definitively absent hub returns
 * undefined.
 */
export function resolveAdapterActionHub(
  env: NodeJS.ProcessEnv = process.env
): ReturnType<typeof optionalHubClient> {
  if (isAdapterActionDirectChild(env)) return undefined
  return optionalHubClient({ env })
}

/** Transport failures fall back to local lifecycle; HTTP refusals do not. */
export function isHubUnavailableError(cause: unknown): boolean {
  return !(cause instanceof ClaraApiError)
}

export function statusReader(client: ClaraClient): () => Promise<unknown> {
  return () => client.hub.status({ signal: AbortSignal.timeout(ADAPTER_ACTION_STATUS_TIMEOUT_MS) })
}

/** Find the hub-local adapter lifecycle for a kind in a GET /v1/status payload. */
export function hubAdapterLifecycleFromStatus(
  status: unknown,
  kind: string
): PanelHarnessLifecycle | undefined {
  if (!isRecord(status) || !Array.isArray(status.harnesses)) return undefined
  const localHost = osHostname()
  const matches = status.harnesses.filter(
    (harness): harness is Record<string, unknown> =>
      isRecord(harness) &&
      harness.kind === kind &&
      harness.forgottenAt === undefined &&
      harness.lifecycle !== undefined
  )
  if (matches.length === 0) return undefined
  const local = matches.find(
    (harness) =>
      isRecord(harness.host) &&
      typeof harness.host.hostname === 'string' &&
      harness.host.hostname === localHost
  )
  const selected = local ?? matches[0]
  return selected ? normalizeAdapterLifecycle(selected.lifecycle) : undefined
}

/**
 * Poll the hub until Start reaches Online or Stop reaches Offline, an Error is
 * reported, or the lifecycle deadline passes. A hub that exposes no lifecycle
 * for the kind is treated as an older hub that accepted the request.
 */
export async function waitForAdapterTransition(
  kind: string,
  action: AdapterHubAction,
  readStatus: () => Promise<unknown>,
  options: AdapterLifecycleWaitOptions = {}
): Promise<AdapterLifecycleWaitOutcome> {
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? defaultSleep
  const pollMs = options.pollMs ?? ADAPTER_ACTION_POLL_MS
  const timeoutMs = options.timeoutMs ?? ADAPTER_ACTION_TIMEOUT_MS
  let timeoutDeadline = now() + timeoutMs
  let last: PanelHarnessLifecycle | undefined

  for (;;) {
    let status: unknown
    try {
      status = await readStatus()
    } catch (error) {
      return { status: 'read_failed', error, ...(last ? { lifecycle: last } : {}) }
    }
    const lifecycle = hubAdapterLifecycleFromStatus(status, kind)
    if (!lifecycle) return { status: 'untracked' }
    last = lifecycle
    if (lifecycle.state === 'error') return { status: 'error', lifecycle }
    if (
      (action === 'start' && lifecycle.state === 'online') ||
      (action === 'stop' && lifecycle.state === 'offline')
    ) {
      return { status: 'settled', lifecycle }
    }
    const deadline = lifecycle.deadlineAt ? Date.parse(lifecycle.deadlineAt) : NaN
    if (Number.isFinite(deadline)) timeoutDeadline = deadline
    if (now() >= timeoutDeadline) {
      return {
        status: 'timeout',
        lifecycle,
        ...(lifecycle.deadlineAt ? { deadlineAt: lifecycle.deadlineAt } : {}),
      }
    }
    await sleep(Math.min(pollMs, Math.max(0, timeoutDeadline - now())))
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
