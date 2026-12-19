import { labHealthSchema, type LabHealth, type LabServiceStatus } from '@clara/api-contract'
import { liveServicesState } from '@clara/service-control'
import type { ApiDependencies, LabEndpoint, LocalServiceControl } from '../api/context.ts'

const HEALTH_TIMEOUT_MS = 1_500

type FetchLike = typeof globalThis.fetch

type LabServiceDeps = Pick<ApiDependencies, 'lab' | 'labService'>

type ProbeOptions = {
  fetch?: FetchLike
}

/**
 * Read the Lab service state without changing it. A local Lab that does not
 * answer is `stopped`; a remote endpoint that does not answer is `unreachable`.
 */
export async function readLabServiceStatus(
  deps: LabServiceDeps,
  options: ProbeOptions = {}
): Promise<LabServiceStatus> {
  const endpoint = deps.lab?.()
  const control = deps.labService?.()
  const controllable = labControlTarget(endpoint, control) !== undefined
  if (!endpoint) {
    return {
      state: 'disabled',
      error: 'The Clara Lab bridge is disabled (CLARA_LAB_URL=off) or has no configured endpoint.',
      controllable: false,
    }
  }

  const base = endpoint.url.replace(/\/+$/, '')
  const fetchImpl = options.fetch ?? fetch
  let response: Response
  try {
    response = await fetchImpl(`${base}/api/health`, {
      method: 'GET',
      headers: healthHeaders(endpoint),
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    })
  } catch {
    if (isLoopbackLabEndpoint(endpoint)) {
      return {
        state: 'stopped',
        error: `The Clara Lab service is not running or did not answer at ${base}.`,
        controllable,
      }
    }
    return {
      state: 'unreachable',
      error: `The Clara Lab service at ${base} is unreachable from the hub.`,
      controllable,
    }
  }

  if (response.status === 401 || response.status === 403) {
    return {
      state: 'unauthorized',
      error:
        'The hub is not authorized to reach the Clara Lab service. Check that CLARA_LAB_TOKEN matches on the hub and the Lab service.',
      controllable,
    }
  }

  if (!response.ok) {
    return {
      state: 'error',
      error: `The Clara Lab service answered HTTP ${response.status}.`,
      controllable,
    }
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    payload = undefined
  }
  const health = parseHealth(payload)
  if (!health) {
    return {
      state: 'error',
      error: 'The Clara Lab service returned an invalid health response.',
      controllable,
    }
  }

  const warning = healthWarning(health)
  return {
    state: 'running',
    ...(warning ? { error: warning } : {}),
    health,
    controllable,
  }
}

/**
 * A live local supervisor and a loopback Lab endpoint let the hub perform
 * `clara services lab start|restart`. Remote bridges, container-managed hubs,
 * and stacks without a supervisor are read-only.
 */
export function labControlTarget(
  endpoint: LabEndpoint | undefined,
  control: LocalServiceControl | undefined
): LocalServiceControl | undefined {
  if (!endpoint || !control) return undefined
  if (!isLoopbackLabEndpoint(endpoint)) return undefined
  if (control.containerized) return undefined
  const state = liveServicesState(control.paths.stateFile)
  if (!state || state.supervisor.state === 'stopping') return undefined
  return control
}

export function canControlLabService(
  endpoint: LabEndpoint | undefined,
  control: LocalServiceControl | undefined
): boolean {
  return labControlTarget(endpoint, control) !== undefined
}

function isLoopbackLabEndpoint(endpoint: LabEndpoint): boolean {
  let url: URL
  try {
    url = new URL(endpoint.url)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host === '::1') return true
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
}

function healthHeaders(endpoint: LabEndpoint): Headers {
  const headers = new Headers({ accept: 'application/json' })
  if (endpoint.token) headers.set('authorization', `Bearer ${endpoint.token}`)
  return headers
}

function parseHealth(value: unknown): LabHealth | undefined {
  if (!isRecord(value)) return undefined
  if (value.ok !== true) return undefined
  if (typeof value.service === 'string' && value.service !== 'clara-lab') return undefined
  const parsed = labHealthSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

function healthWarning(health: LabHealth): string | undefined {
  const lastError = health.lastError?.trim()
  if (lastError) return lastError
  if (health.connected === false) {
    return health.tokenPresent === false
      ? 'Clara Lab is running, but its engine token is missing.'
      : 'Clara Lab is running, but it is not connected to the engine.'
  }
  return undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
