import {
  claraHarnessRunnerDetailsSchema,
  claraRunnerLogsResponseSchema,
  type ClaraHarnessRunnerAction,
  type ClaraHarnessRunnerDetails,
  type ClaraHarnessRunnerStatus,
  type ClaraRunnerLogsResponse,
} from '@clara/api-contract'
import type { HarnessRequestInput } from '@clara/harness-protocol'
import { PanelControlError } from '../panel/controls.ts'
import { HarnessOfflineError, type HarnessConnection } from './types.ts'

const READ_TIMEOUT_MS = 5_000
const ACTION_TIMEOUT_MS = 20_000

/** The slice of `HarnessManager` that runner control needs. */
export type HarnessRunnerSource = {
  list(): HarnessConnection[]
  requestFor(harnessId: string, input: HarnessRequestInput, signal: AbortSignal): Promise<Response>
}

/**
 * Read the device runner through one adapter. This never throws for an
 * offline or old adapter, so the panel can render a state for every device.
 */
export async function readHarnessRunner(
  harness: HarnessRunnerSource,
  id: string
): Promise<ClaraHarnessRunnerStatus> {
  const connection = findConnection(harness, id)
  if (!connection.online) return unavailable('The adapter is offline.')
  try {
    const response = await harness.requestFor(
      connection.harnessId,
      { method: 'GET', path: '/runner' },
      AbortSignal.timeout(READ_TIMEOUT_MS)
    )
    if (response.status === 404) {
      return {
        state: 'unsupported',
        enabled: false,
        workspaces: [],
        message: 'Update the adapter to control its runner from the panel.',
      }
    }
    if (!response.ok) {
      const failure = await readFailure(response)
      return unavailable(failure ?? `The adapter answered with ${response.status}.`)
    }
    return toRunnerStatus(await response.json())
  } catch (cause) {
    if (cause instanceof HarnessOfflineError) return unavailable('The adapter went offline.')
    if (cause instanceof Error && cause.name === 'TimeoutError') {
      return unavailable('The adapter did not answer in time.')
    }
    return unavailable(cause instanceof Error ? cause.message : String(cause))
  }
}

/** Start or stop the device runner request of one adapter. */
export async function runHarnessRunnerAction(
  harness: HarnessRunnerSource,
  id: string,
  action: ClaraHarnessRunnerAction
): Promise<ClaraHarnessRunnerStatus> {
  const response = await adapterRequest(
    harness,
    id,
    { method: 'POST', path: `/runner/${action}` },
    ACTION_TIMEOUT_MS,
    `The adapter refused the runner ${action}.`
  )
  return toRunnerStatus(await response.json())
}

/** Read the full runner report of one adapter's machine. */
export async function readHarnessRunnerDetails(
  harness: HarnessRunnerSource,
  id: string
): Promise<ClaraHarnessRunnerDetails> {
  const response = await adapterRequest(
    harness,
    id,
    { method: 'GET', path: '/runner/details' },
    READ_TIMEOUT_MS,
    'The adapter could not read its runner.'
  )
  return parseReport(claraHarnessRunnerDetailsSchema, response)
}

/** Stop serving one workspace on the machine that runs one adapter. */
export async function stopHarnessRunnerWorkspace(
  harness: HarnessRunnerSource,
  id: string,
  workspace: string
): Promise<ClaraHarnessRunnerDetails> {
  const response = await adapterRequest(
    harness,
    id,
    {
      method: 'POST',
      path: '/runner/workspaces/stop',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspace }),
    },
    ACTION_TIMEOUT_MS,
    'The adapter could not stop that workspace.'
  )
  return parseReport(claraHarnessRunnerDetailsSchema, response)
}

export async function readHarnessRunnerLogs(
  harness: HarnessRunnerSource,
  id: string,
  tail?: number
): Promise<ClaraRunnerLogsResponse> {
  const response = await adapterRequest(
    harness,
    id,
    {
      method: 'GET',
      path: '/runner/logs',
      ...(tail !== undefined ? { search: `?tail=${tail}` } : {}),
    },
    READ_TIMEOUT_MS,
    'The adapter could not read its runner log.'
  )
  return parseReport(claraRunnerLogsResponseSchema, response)
}

async function parseReport<T>(
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  response: Response
): Promise<T> {
  const parsed = schema.safeParse(await response.json().catch(() => undefined))
  if (!parsed.success) {
    throw new PanelControlError(
      502,
      'runner_invalid',
      'The adapter returned a runner report this hub cannot read.'
    )
  }
  return parsed.data
}

/** Send one runner request, turning every failure into an API error. */
async function adapterRequest(
  harness: HarnessRunnerSource,
  id: string,
  input: HarnessRequestInput,
  timeoutMs: number,
  refused: string
): Promise<Response> {
  const connection = findConnection(harness, id)
  if (!connection.online) {
    throw new PanelControlError(
      409,
      'harness_offline',
      'Connect the adapter before using its runner.'
    )
  }
  let response: Response
  try {
    response = await harness.requestFor(connection.harnessId, input, AbortSignal.timeout(timeoutMs))
  } catch (cause) {
    if (cause instanceof HarnessOfflineError) {
      throw new PanelControlError(409, 'harness_offline', 'The adapter went offline.')
    }
    if (cause instanceof Error && cause.name === 'TimeoutError') {
      throw new PanelControlError(504, 'runner_timeout', 'The adapter did not answer in time.')
    }
    throw cause
  }
  if (response.status === 404) {
    throw new PanelControlError(
      409,
      'runner_unsupported',
      'This adapter version cannot control its runner. Update the adapter.'
    )
  }
  if (!response.ok) {
    throw new PanelControlError(
      response.status,
      'runner_failed',
      (await readFailure(response)) ?? refused
    )
  }
  return response
}

function findConnection(harness: HarnessRunnerSource, id: string): HarnessConnection {
  const connection = harness.list().find((item) => item.id === id)
  if (!connection) {
    throw new PanelControlError(
      404,
      'harness_not_found',
      'That harness connection no longer exists.'
    )
  }
  return connection
}

function unavailable(message: string): ClaraHarnessRunnerStatus {
  return { state: 'unavailable', enabled: false, workspaces: [], message }
}

/** Map the adapter report onto the hub DTO, dropping anything malformed. */
export function toRunnerStatus(value: unknown): ClaraHarnessRunnerStatus {
  if (!value || typeof value !== 'object') return unavailable('The adapter returned no runner.')
  const report = value as Record<string, unknown>
  const running = report.running === true
  const enabled = report.enabled === true
  const workspaces = Array.isArray(report.workspaces)
    ? report.workspaces.filter((entry): entry is string => typeof entry === 'string')
    : []
  return {
    state: running ? 'running' : enabled ? 'idle' : 'stopped',
    enabled,
    ...(typeof report.auto === 'boolean' ? { auto: report.auto } : {}),
    ...(running && isInteger(report.pid) ? { pid: report.pid } : {}),
    ...(running && isFiniteNumber(report.startedAt) ? { startedAt: report.startedAt } : {}),
    workspaces,
    ...(isInteger(report.consumers) ? { consumers: report.consumers } : {}),
    ...(typeof report.owner === 'string' && report.owner ? { owner: report.owner } : {}),
  }
}

async function readFailure(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { error?: { message?: unknown } }
    return typeof body.error?.message === 'string' ? body.error.message : undefined
  } catch {
    return undefined
  }
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
