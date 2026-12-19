import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Server } from 'node:http'
import {
  clearPanelBackendHandoff,
  PANEL_BACKEND_TOKEN_HEADER,
  panelBackendFile,
  writePanelBackendHandoff,
} from '@clara/runtime-state'
import {
  InstallRequestError,
  isAdapterInstallMethod,
  readInstallFailure,
  validateDockerTarget,
  validateHarnessPath,
  validateKind,
  validateOpencodeUrl,
  validateSshTarget,
} from '@clara/adapter-install'
import {
  isSyncIntervalMs,
  MAX_DEVICE_ALIAS_LENGTH,
  parseHarnessPairingInput,
  PROTOCOL_VERSION,
  type AdapterInstallJobInput,
  type PanelAuthInfo,
  type PanelCasesControl,
  type PanelCasesMutationResponse,
  type PanelCasesTarget,
  type PanelCasesUpdate,
  type PanelConfigUpdate,
  type PanelFeatureName,
  type PanelHarnessSetupMode,
  type PanelHistoryUpdate,
  type PanelInstallHostInput,
  type PanelMutationResponse,
  type PanelRegistrySourceInput,
  type PanelRelayUpdate,
  type PanelRoutingScopeType,
  type PanelRoutingUpdate,
  type PanelSshForwardTarget,
  type PanelSshLinkInput,
  type PanelSshLinkUpdate,
  type PanelThreadsQuery,
} from '@clara/shared-types'
import { SERVER_VERSION } from '../version.ts'
import { PanelAuth, PanelAuthError, type PanelAuthUser, type PanelLoginResult } from './auth.ts'
import {
  readControlFailure,
  type PanelCaseControl,
  type PanelControlService,
  type PanelRoutingControl,
  type PanelSshLinkLogQuery,
} from './controls.ts'
import { isLoopbackAddress, PANEL_SECURITY_HEADERS } from './security.ts'
import { validateLinkId, validateSshLinkCreate, validateSshLinkUpdate } from '../ssh/validation.ts'
import type { PanelDataSource } from './runtime.ts'
import type { PanelFeature } from './feature.ts'
import type { InstallService } from './install-service.ts'
import type { RegistryService } from '../registry/registry-service.ts'

const API_PATH = '/panel/api/v1/status'
const LOGIN_PATH = '/panel/api/v1/login'
const SETUP_PATH = '/panel/api/v1/setup'
const PASSWORD_PATH = '/panel/api/v1/account/password'
const FEATURES_PATH = '/panel/api/v1/features'
const AGENT_PATH = '/panel/api/v1/agent'
const THREADS_PATH = '/panel/api/v1/threads'
const CASES_PATH = '/panel/api/v1/cases'
const CASES_CATALOG_PATH = '/panel/api/v1/cases/catalog'
const ROUTING_PATH = '/panel/api/v1/routing'
const ROUTING_CATALOG_PATH = '/panel/api/v1/routing/catalog'
const MONITORING_PATH = '/panel/api/v1/monitoring'
const SYNC_PATH = '/panel/api/v1/sync'
const ORCHESTRATION_PATH = '/panel/api/v1/orchestration'
const HISTORY_PATH = '/panel/api/v1/history'
const HISTORY_CLEAR_PATH = '/panel/api/v1/history/clear'
const HISTORY_THREADS_PREFIX = '/panel/api/v1/history/threads/'
const CONFIG_PATH = '/panel/api/v1/config'
const RELAY_PATH = '/panel/api/v1/relay'
const RELAY_ROOM_PATH = '/panel/api/v1/relay/room'
const PUSH_PATH = '/panel/api/v1/push'
const HARNESSES_PREFIX = '/panel/api/v1/harnesses'
const SSH_LINKS_PREFIX = '/panel/api/v1/ssh-links'
const DEVICES_PREFIX = '/panel/api/v1/devices'
const INSTALL_PATH = '/panel/api/v1/install'
const INSTALL_TARGETS_PATH = `${INSTALL_PATH}/targets`
const INSTALL_JOBS_PATH = `${INSTALL_PATH}/jobs`
const INSTALL_JOBS_PREFIX = `${INSTALL_JOBS_PATH}/`
const REGISTRIES_PATH = '/panel/api/v1/registries'
const STORE_PATH = '/panel/api/v1/store'
const HEALTH_PATH = '/health'
const PANEL_HEADER = 'x-clara-panel'
const TUNNEL_HEADER = 'x-clara-panel-transport'
const MAX_BODY_BYTES = 8 * 1024
const FEATURE_NAMES: PanelFeatureName[] = ['opencode', 'local', 'relay', 'push']
const LOOPBACK_BIND_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

export type PanelBackendServerOptions = {
  source: PanelDataSource
  controls?: PanelControlService
  /** Optional hub-owned Case settings and catalog, supplied when available. */
  cases?: PanelCaseControl
  /** Optional engine routing defaults, supplied when the hub can reach the engine. */
  routing?: PanelRoutingControl
  install?: InstallService
  registry?: RegistryService
  feature?: PanelFeature
  auth: PanelAuth
  port: number
  /** The private panel channel is always loopback-only. */
  host?: string
  /** The 0600 handoff file carrying this launch's token and endpoint. */
  handoffFile?: string
  /** Starts the hub transports after the first owner account is created. */
  onSetupComplete?: () => Promise<void> | void
  log?: (message: string, detail?: unknown) => void
}

export type PanelBackendServer = {
  url: string
  port: number
  host: string
  token: string
  handoffFile: string
  close: () => Promise<void>
}

export async function startPanelBackendServer(
  options: PanelBackendServerOptions
): Promise<PanelBackendServer> {
  const host = options.host ?? '127.0.0.1'
  if (!LOOPBACK_BIND_HOSTS.has(host)) {
    throw new Error(`The hub panel backend only binds loopback, not ${host}`)
  }
  const token = randomBytes(32).toString('base64url')
  const handoffFile = options.handoffFile ?? panelBackendFile(process.env)

  // Cookies are host-scoped, so unrelated apps on 127.0.0.1 can share a jar
  // larger than Node's 16k default.
  const server = createServer({ maxHeaderSize: 64 * 1024 }, (request, response) => {
    void handleRequest(request, response, {
      source: options.source,
      controls: options.controls,
      cases: options.cases,
      routing: options.routing,
      install: options.install,
      registry: options.registry,
      feature: options.feature,
      auth: options.auth,
      host,
      token,
      onSetupComplete: options.onSetupComplete,
      log: options.log,
    }).catch((cause) => {
      options.log?.('panel backend request failed', cause)
      if (!response.headersSent && !response.destroyed) {
        sendJson(response, request.method, 500, {
          error: { code: 'internal', message: 'The hub panel could not complete the request' },
        })
      } else if (!response.destroyed) {
        response.end()
      }
    })
  })

  try {
    await listen(server, host, options.port)
  } catch (cause) {
    if (
      options.port !== 0 &&
      cause instanceof Error &&
      (cause as NodeJS.ErrnoException).code === 'EADDRINUSE'
    ) {
      options.log?.(`panel backend port ${options.port} is busy; choosing an ephemeral port`)
      await listen(server, host, 0)
    } else {
      await closeServer(server)
      throw cause
    }
  }
  const address = server.address()
  if (!address || typeof address === 'string') {
    await closeServer(server)
    throw new Error('The panel backend server did not report a TCP address')
  }
  const port = address.port
  const url = `http://${formatHost(host)}:${port}/`
  try {
    writePanelBackendHandoff(
      {
        schema: 1,
        pid: process.pid,
        host,
        port,
        url,
        token,
        startedAt: new Date().toISOString(),
        version: SERVER_VERSION,
      },
      handoffFile
    )
  } catch (cause) {
    await closeServer(server)
    throw cause
  }
  const onExit = (): void => clearPanelBackendHandoff(process.pid, handoffFile)
  process.once('exit', onExit)
  let closed = false
  return {
    url,
    port,
    host,
    token,
    handoffFile,
    close: async () => {
      if (closed) return
      closed = true
      process.off('exit', onExit)
      clearPanelBackendHandoff(process.pid, handoffFile)
      await closeServer(server)
    },
  }
}

type RequestContext = {
  source: PanelDataSource
  controls?: PanelControlService
  cases?: PanelCaseControl
  routing?: PanelRoutingControl
  install?: InstallService
  registry?: RegistryService
  feature?: PanelFeature
  auth: PanelAuth
  host: string
  token: string
  onSetupComplete?: () => Promise<void> | void
  log?: (message: string, detail?: unknown) => void
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext
): Promise<void> {
  for (const [name, value] of Object.entries(PANEL_SECURITY_HEADERS)) {
    response.setHeader(name, value)
  }

  const method = request.method ?? 'GET'
  if (!isLoopbackAddress(request.socket.remoteAddress)) {
    sendJson(response, method, 403, {
      error: { code: 'forbidden', message: 'The hub panel backend is only available on loopback' },
    })
    return
  }

  let pathname: string
  try {
    pathname = new URL(request.url ?? '/', 'http://localhost').pathname
  } catch {
    sendJson(response, method, 400, {
      error: { code: 'bad_request', message: 'Invalid request path' },
    })
    return
  }

  if (pathname === HEALTH_PATH && (method === 'GET' || method === 'HEAD')) {
    sendJson(response, method, 200, {
      ok: true,
      service: 'clara-server',
      version: SERVER_VERSION,
      protocol: PROTOCOL_VERSION,
      mode: isContainerized() ? 'container' : 'local',
      host: context.host,
      bindHost: context.host,
      setupRequired: !context.auth.configured(),
      setupTokenRequired: context.auth.requiresSetupToken(),
    })
    return
  }

  if (pathname === '/panel/api' || pathname.startsWith('/panel/api/')) {
    if (!backendTokenMatches(request, context.token)) {
      sendJson(response, method, 401, {
        error: {
          code: 'backend_unauthorized',
          message: 'The panel backend requires its launch token',
        },
      })
      return
    }

    if (pathname === '/panel/api') {
      sendJson(response, method, 404, {
        error: { code: 'not_found', message: 'Unknown panel endpoint' },
      })
      return
    }

    if (pathname === LOGIN_PATH) {
      await handleLogin(request, response, context, method)
      return
    }

    if (pathname === SETUP_PATH) {
      await handleSetup(request, response, context, method)
      return
    }

    if (!context.auth.configured()) {
      sendJson(response, method, 503, {
        error: {
          code: 'setup_required',
          message: 'Create the hub owner account before using the panel API',
        },
      })
      return
    }

    const user = context.auth.userForToken(loginToken(request))
    if (!user) {
      sendJson(response, method, 401, {
        error: { code: 'unauthorized', message: 'Sign in to the hub panel' },
      })
      return
    }

    if (context.feature) {
      const handled = await context.feature.handleRequest({
        request,
        response,
        method,
        pathname,
        user,
        auth: authInfo(user),
        readJson: () => readJsonBody(request),
        sendJson: (status, body, headers) => sendJson(response, method, status, body, headers),
        requireMutation: (requireJson) =>
          requireMutationHeader(request, response, method, requireJson),
        log: (message, detail) => context.log?.(message, detail),
      })
      if (handled) return
    }

    if (pathname === CASES_PATH || pathname === CASES_CATALOG_PATH) {
      await handleCases(request, response, context, method, pathname)
      return
    }

    if (pathname === ROUTING_PATH || pathname === ROUTING_CATALOG_PATH) {
      await handleRouting(request, response, context, method, pathname)
      return
    }

    if (pathname === THREADS_PATH) {
      await handleThreads(request, response, context, method)
      return
    }

    if (pathname === STORE_PATH) {
      await handleStore(request, response, context, method)
      return
    }

    if (pathname === INSTALL_PATH || pathname.startsWith(`${INSTALL_PATH}/`)) {
      await handleInstall(request, response, context, method, pathname)
      return
    }

    if (pathname === REGISTRIES_PATH || pathname.startsWith(`${REGISTRIES_PATH}/`)) {
      await handleRegistries(request, response, context, method, pathname)
      return
    }

    if (pathname === API_PATH) {
      if (method !== 'GET' && method !== 'HEAD') {
        response.setHeader('allow', 'GET, HEAD')
        sendJson(response, method, 405, {
          error: { code: 'method_not_allowed', message: 'The status endpoint is read-only' },
        })
        return
      }
      try {
        const snapshot = await context.source.snapshot(authInfo(user))
        sendJson(response, method, 200, snapshot)
      } catch (cause) {
        context.log?.('could not build the panel snapshot', cause)
        sendJson(response, method, 500, {
          error: { code: 'snapshot_failed', message: 'Could not read the hub status' },
        })
      }
      return
    }

    if (pathname === PASSWORD_PATH) {
      await handlePassword(request, response, context, method, user)
      return
    }

    if (pathname === HARNESSES_PREFIX || pathname.startsWith(`${HARNESSES_PREFIX}/`)) {
      await handleHarness(request, response, context, method, pathname)
      return
    }

    if (pathname === SSH_LINKS_PREFIX || pathname.startsWith(`${SSH_LINKS_PREFIX}/`)) {
      await handleSshLinks(request, response, context, method, pathname)
      return
    }

    if (pathname === DEVICES_PREFIX || pathname.startsWith(`${DEVICES_PREFIX}/`)) {
      await handleDevices(request, response, context, method, pathname)
      return
    }

    if (pathname === RELAY_PATH || pathname === RELAY_ROOM_PATH) {
      await handleRelay(request, response, context, method, pathname)
      return
    }

    if (pathname === HISTORY_CLEAR_PATH) {
      await handleHistoryClear(request, response, context, method)
      return
    }

    if (method === 'DELETE' && pathname === HISTORY_PATH) {
      await handleHistoryClear(request, response, context, method)
      return
    }

    if (method === 'DELETE' && pathname.startsWith(HISTORY_THREADS_PREFIX)) {
      const threadID = decodeHistoryThread(pathname.slice(HISTORY_THREADS_PREFIX.length))
      if (!threadID) {
        sendJson(response, method, 400, {
          error: { code: 'invalid_request', message: 'Invalid thread ID' },
        })
        return
      }
      await handleHistoryClear(request, response, context, method, threadID)
      return
    }

    if (method === 'POST') {
      await handleMutation(request, response, context, pathname)
      return
    }

    if (method !== 'GET' && method !== 'HEAD') {
      response.setHeader('allow', 'GET, HEAD')
      sendJson(response, method, 405, {
        error: { code: 'method_not_allowed', message: 'Unknown panel endpoint' },
      })
      return
    }

    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'Unknown panel endpoint' },
    })
    return
  }

  sendJson(response, method, 404, {
    error: { code: 'not_found', message: 'Not found' },
  })
}

async function handleThreads(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string
): Promise<void> {
  if (method !== 'GET' && method !== 'HEAD') {
    response.setHeader('allow', 'GET, HEAD')
    sendJson(response, method, 405, {
      error: { code: 'method_not_allowed', message: 'The threads endpoint is read-only' },
    })
    return
  }

  // Call the source as the receiver: its methods are class methods, so a
  // detached call would run with an undefined `this`.
  const source = context.source
  if (!source.threads) {
    sendJson(response, method, 503, {
      error: { code: 'threads_unavailable', message: 'Thread monitoring is unavailable' },
    })
    return
  }

  const url = new URL(request.url ?? '/', 'http://localhost')
  const query = threadsQuery(url.searchParams)
  if (!query.ok) {
    sendJson(response, method, 400, {
      error: { code: 'invalid_query', message: query.message },
    })
    return
  }

  try {
    sendJson(response, method, 200, await source.threads(query.value))
  } catch (cause) {
    context.log?.('panel thread monitor failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'threads_failed', message: 'Could not read threads from paired harnesses' },
    })
  }
}

type ThreadsQueryResult = { ok: true; value: PanelThreadsQuery } | { ok: false; message: string }

function threadsQuery(params: URLSearchParams): ThreadsQueryResult {
  const query: PanelThreadsQuery = {}
  const harnessID = params.get('harnessID')
  if (harnessID !== null) {
    const value = harnessID.trim()
    if (!value || value.length > 128) return { ok: false, message: 'Invalid harnessID' }
    query.harnessID = value
  }

  const running = booleanParam(params, 'running')
  if (running === 'invalid') return { ok: false, message: 'Invalid running filter' }
  if (running !== undefined) query.runningOnly = running

  const archived = booleanParam(params, 'archived')
  if (archived === 'invalid') return { ok: false, message: 'Invalid archived filter' }
  if (archived !== undefined) query.includeArchived = archived

  const search = params.get('q')
  if (search !== null) {
    const value = search.trim()
    if (value.length > 200) return { ok: false, message: 'Search text is too long' }
    if (value) query.search = value
  }

  const limit = params.get('limit')
  if (limit !== null) {
    if (!/^\d+$/.test(limit)) return { ok: false, message: 'Invalid limit' }
    const value = Number(limit)
    if (value < 1 || value > 500) return { ok: false, message: 'Limit must be between 1 and 500' }
    query.limit = value
  }

  return { ok: true, value: query }
}

function booleanParam(params: URLSearchParams, name: string): boolean | undefined | 'invalid' {
  const value = params.get(name)
  if (value === null) return undefined
  if (value === 'true') return true
  if (value === 'false') return false
  return 'invalid'
}

const MAX_CASES_NAME_LENGTH = 200
const MAX_CASES_THRESHOLD = 1_000
const MAX_CASES_MIN_SUMMARY_INTERVAL_MS = 7 * 24 * 60 * 60 * 1_000

const CASES_UPDATE_FIELDS = [
  'enabled',
  'target',
  'adapterId',
  'provider',
  'model',
  'userTurnThreshold',
  'assistantMessageInterval',
  'minSummaryIntervalMs',
] as const

async function handleCases(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string,
  pathname: string
): Promise<void> {
  const cases = context.cases
  if (!cases) {
    sendJson(response, method, 503, {
      error: { code: 'cases_unavailable', message: 'Case management is unavailable on this hub' },
    })
    return
  }

  if (pathname === CASES_CATALOG_PATH) {
    if (method !== 'GET' && method !== 'HEAD') {
      response.setHeader('allow', 'GET, HEAD')
      sendJson(response, method, 405, {
        error: { code: 'method_not_allowed', message: 'The Case catalog endpoint is read-only' },
      })
      return
    }

    const adapterId = new URL(request.url ?? '/', 'http://localhost').searchParams
      .get('adapterId')
      ?.trim()
    if (!adapterId || adapterId.length > MAX_CASES_NAME_LENGTH) {
      sendJson(response, method, 400, {
        error: { code: 'invalid_query', message: 'A valid adapterId is required' },
      })
      return
    }

    try {
      sendJson(response, method, 200, await cases.catalog(adapterId))
    } catch (cause) {
      const failure = readControlFailure(cause)
      if (failure) {
        sendJson(response, method, failure.status, {
          error: { code: failure.code, message: failure.message },
        })
        return
      }
      context.log?.('panel case catalog failed', cause)
      sendJson(response, method, 502, {
        error: { code: 'catalog_failed', message: 'Could not load the adapter model catalog' },
      })
    }
    return
  }

  if (method === 'GET' || method === 'HEAD') {
    try {
      sendJson(response, method, 200, { cases: cases.read() })
    } catch (cause) {
      context.log?.('panel case settings read failed', cause)
      sendJson(response, method, 500, {
        error: { code: 'cases_failed', message: 'Could not read the Case settings' },
      })
    }
    return
  }

  if (method !== 'POST') {
    response.setHeader('allow', 'GET, HEAD, POST')
    sendJson(response, method, 405, {
      error: { code: 'method_not_allowed', message: 'Use POST to change the Case settings' },
    })
    return
  }
  if (!requireMutationHeader(request, response, method, true)) return

  const body = await readJsonBody(request)
  if (!body.ok) return sendBodyFailure(response, method, body)
  if (!isRecord(body.value)) {
    sendJson(response, method, 400, {
      error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
    })
    return
  }

  const parsed = panelCasesUpdate(body.value)
  if (typeof parsed === 'string') return invalidField(response, method, parsed)

  let current: PanelCasesControl
  try {
    current = cases.read()
  } catch (cause) {
    context.log?.('panel case settings read failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'cases_failed', message: 'Could not read the Case settings' },
    })
    return
  }

  const merged = mergeCasesUpdate(current, parsed)
  if (typeof merged === 'string') return invalidField(response, method, merged)

  try {
    const payload: PanelCasesMutationResponse = { cases: await cases.update(merged) }
    sendJson(response, method, 200, payload)
  } catch (cause) {
    const failure = readControlFailure(cause)
    if (failure) {
      sendJson(response, method, failure.status, {
        error: { code: failure.code, message: failure.message },
      })
      return
    }
    context.log?.('panel case settings update failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'cases_failed', message: 'Could not update the Case settings' },
    })
  }
}

/** Validate the shape of a Case settings edit without reading current values. */
function panelCasesUpdate(value: Record<string, unknown>): PanelCasesUpdate | string {
  const unknown = unknownFields(value, [...CASES_UPDATE_FIELDS])
  if (unknown) return unknown

  const update: PanelCasesUpdate = {}
  if ('enabled' in value) {
    if (typeof value.enabled !== 'boolean') return 'enabled'
    update.enabled = value.enabled
  }
  if ('target' in value) {
    if (!isPanelCasesTarget(value.target)) return 'target'
    update.target = value.target
  }
  for (const field of ['adapterId', 'provider', 'model'] as const) {
    if (!(field in value)) continue
    const string = value[field]
    if (typeof string !== 'string' || string.length > MAX_CASES_NAME_LENGTH) return field
    update[field] = string.trim()
  }
  for (const field of ['userTurnThreshold', 'assistantMessageInterval'] as const) {
    if (!(field in value)) continue
    const raw = value[field]
    if (!isCasesInteger(raw, 1, MAX_CASES_THRESHOLD)) return field
    update[field] = raw
  }
  if ('minSummaryIntervalMs' in value) {
    const raw = value.minSummaryIntervalMs
    if (!isCasesInteger(raw, 0, MAX_CASES_MIN_SUMMARY_INTERVAL_MS)) {
      return 'minSummaryIntervalMs'
    }
    update.minSummaryIntervalMs = raw
  }
  if (Object.keys(update).length === 0) return 'a Case setting'
  return update
}

/**
 * Merge an edit over the current settings. A thread target clears the fixed
 * fields; a fixed target requires all three. Disabling Case management is
 * always allowed so a broken fixed target can be turned off.
 */
function mergeCasesUpdate(
  current: PanelCasesControl,
  patch: PanelCasesUpdate
): PanelCasesUpdate | string {
  const target = patch.target ?? current.target
  const next: PanelCasesUpdate = { ...patch, target }

  if (target === 'thread') {
    next.adapterId = ''
    next.provider = ''
    next.model = ''
    return next
  }

  const touchesTarget =
    patch.target !== undefined ||
    patch.adapterId !== undefined ||
    patch.provider !== undefined ||
    patch.model !== undefined
  if (!touchesTarget && patch.enabled === false) return next

  const adapterId = (patch.adapterId ?? current.adapterId).trim()
  const provider = (patch.provider ?? current.provider).trim()
  const model = (patch.model ?? current.model).trim()
  if (!adapterId) return 'adapterId'
  if (!provider) return 'provider'
  if (!model) return 'model'
  next.adapterId = adapterId
  next.provider = provider
  next.model = model
  return next
}

function isPanelCasesTarget(value: unknown): value is PanelCasesTarget {
  return value === 'thread' || value === 'fixed'
}

function isCasesInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

const MAX_ROUTING_SCOPE_ID_LENGTH = 2_048
const ROUTING_SCOPE_TYPES: PanelRoutingScopeType[] = [
  'workspace',
  'space',
  'project',
  'package',
  'pipeline',
  'step',
]
const ROUTING_UPDATE_FIELDS = [
  'workspace',
  'scopeType',
  'scopeId',
  'adapter',
  'provider',
  'model',
] as const

async function handleRouting(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string,
  pathname: string
): Promise<void> {
  const routing = context.routing
  if (!routing) {
    sendJson(response, method, 503, {
      error: {
        code: 'routing_unavailable',
        message: 'Engine routing is unavailable on this hub',
      },
    })
    return
  }

  if (pathname === ROUTING_CATALOG_PATH) {
    if (method !== 'GET' && method !== 'HEAD') {
      response.setHeader('allow', 'GET, HEAD')
      sendJson(response, method, 405, {
        error: { code: 'method_not_allowed', message: 'The routing catalog is read-only' },
      })
      return
    }

    const adapterId = new URL(request.url ?? '/', 'http://localhost').searchParams
      .get('adapterId')
      ?.trim()
    if (!adapterId || adapterId.length > MAX_CASES_NAME_LENGTH) {
      sendJson(response, method, 400, {
        error: { code: 'invalid_query', message: 'A valid adapterId is required' },
      })
      return
    }

    try {
      sendJson(response, method, 200, await routing.catalog(adapterId))
    } catch (cause) {
      const failure = readControlFailure(cause)
      if (failure) {
        sendJson(response, method, failure.status, {
          error: { code: failure.code, message: failure.message },
        })
        return
      }
      context.log?.('panel routing catalog failed', cause)
      sendJson(response, method, 502, {
        error: { code: 'catalog_failed', message: 'Could not load the adapter model catalog' },
      })
    }
    return
  }

  if (method === 'GET' || method === 'HEAD') {
    try {
      sendJson(response, method, 200, await routing.read())
    } catch (cause) {
      const failure = readControlFailure(cause)
      if (failure) {
        sendJson(response, method, failure.status, {
          error: { code: failure.code, message: failure.message },
        })
        return
      }
      context.log?.('panel routing read failed', cause)
      sendJson(response, method, 500, {
        error: { code: 'routing_failed', message: 'Could not read the engine routing defaults' },
      })
    }
    return
  }

  if (method !== 'PUT') {
    response.setHeader('allow', 'GET, HEAD, PUT')
    sendJson(response, method, 405, {
      error: { code: 'method_not_allowed', message: 'Use PUT to change the routing defaults' },
    })
    return
  }
  if (!requireMutationHeader(request, response, method, true)) return

  const body = await readJsonBody(request)
  if (!body.ok) return sendBodyFailure(response, method, body)
  if (!isRecord(body.value)) {
    sendJson(response, method, 400, {
      error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
    })
    return
  }

  const parsed = panelRoutingUpdate(body.value)
  if (typeof parsed === 'string') return invalidField(response, method, parsed)

  try {
    sendJson(response, method, 200, await routing.update(parsed))
  } catch (cause) {
    const failure = readControlFailure(cause)
    if (failure) {
      sendJson(response, method, failure.status, {
        error: { code: failure.code, message: failure.message },
      })
      return
    }
    context.log?.('panel routing update failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'routing_failed', message: 'Could not update the engine routing defaults' },
    })
  }
}

/** Validate the shape of a routing edit before the engine sees it. */
function panelRoutingUpdate(value: Record<string, unknown>): PanelRoutingUpdate | string {
  const unknown = unknownFields(value, [...ROUTING_UPDATE_FIELDS])
  if (unknown) return unknown
  if (!isPanelRoutingScopeType(value.scopeType)) return 'scopeType'

  const update: PanelRoutingUpdate = { scopeType: value.scopeType }

  if ('workspace' in value) {
    if (
      typeof value.workspace !== 'string' ||
      value.workspace.length > MAX_ROUTING_SCOPE_ID_LENGTH
    ) {
      return 'workspace'
    }
    const workspace = value.workspace.trim()
    if (workspace) update.workspace = workspace
  }

  if ('scopeId' in value) {
    if (typeof value.scopeId !== 'string' || value.scopeId.length > MAX_ROUTING_SCOPE_ID_LENGTH) {
      return 'scopeId'
    }
    const scopeId = value.scopeId.trim()
    if (scopeId) update.scopeId = scopeId
  }
  if (update.scopeType !== 'workspace' && !update.scopeId) return 'scopeId'

  for (const field of ['adapter', 'provider', 'model'] as const) {
    if (!(field in value)) continue
    const selection = value[field]
    if (typeof selection !== 'string' || selection.length > MAX_ROUTING_SCOPE_ID_LENGTH) {
      return field
    }
    update[field] = selection.trim()
  }

  return update
}

function isPanelRoutingScopeType(value: unknown): value is PanelRoutingScopeType {
  return ROUTING_SCOPE_TYPES.includes(value as PanelRoutingScopeType)
}

async function handleLogin(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string
): Promise<void> {
  if (method === 'GET' || method === 'HEAD') {
    const status = context.auth.status(loginToken(request))
    sendJson(response, method, 200, status)
    return
  }

  if (method === 'DELETE') {
    const token = loginToken(request)
    const user = context.auth.userForToken(token)
    if (!user) {
      sendJson(response, method, 401, {
        error: { code: 'unauthorized', message: 'Sign in to the hub panel' },
      })
      return
    }
    if (!requireMutationHeader(request, response, method)) return
    context.auth.logout(token)
    sendJson(
      response,
      method,
      200,
      { ok: true },
      { 'set-cookie': context.auth.clearCookieHeader() }
    )
    return
  }

  if (method !== 'POST') {
    response.setHeader('allow', 'GET, HEAD, POST, DELETE')
    sendJson(response, method, 405, {
      error: { code: 'method_not_allowed', message: 'Unsupported login method' },
    })
    return
  }

  if (!requireMutationHeader(request, response, method, true)) return
  const body = await readJsonBody(request)
  if (!body.ok) {
    sendJson(response, method, body.status, { error: { code: body.code, message: body.message } })
    return
  }
  if (!isRecord(body.value)) {
    sendJson(response, method, 400, {
      error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
    })
    return
  }
  const unknown = unknownFields(body.value, ['username', 'password', 'remember'])
  if (unknown) return invalidField(response, method, unknown)
  const username = body.value.username
  const password = body.value.password
  const remember = body.value.remember
  if (typeof username !== 'string' || typeof password !== 'string') {
    return invalidField(response, method, 'username or password')
  }
  if (remember !== undefined && typeof remember !== 'boolean') {
    return invalidField(response, method, 'remember')
  }

  try {
    const result = await context.auth.login(
      username,
      password,
      requestSource(request),
      remember === true
    )
    sendJson(response, method, 200, loginBody(request, result), {
      'set-cookie': context.auth.cookieHeader(result.token, result.maxAgeSeconds),
    })
  } catch (cause) {
    sendAuthFailure(response, method, cause)
  }
}

async function handleSetup(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string
): Promise<void> {
  if (method !== 'POST') {
    response.setHeader('allow', 'POST')
    sendJson(response, method, 405, {
      error: { code: 'method_not_allowed', message: 'Use POST to set up the panel' },
    })
    return
  }
  if (!requireMutationHeader(request, response, method, true)) return
  const body = await readJsonBody(request)
  if (!body.ok) {
    sendJson(response, method, body.status, { error: { code: body.code, message: body.message } })
    return
  }
  if (!isRecord(body.value)) {
    sendJson(response, method, 400, {
      error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
    })
    return
  }
  const unknown = unknownFields(body.value, ['token', 'username', 'password', 'remember'])
  if (unknown) return invalidField(response, method, unknown)
  const token = body.value.token
  const username = body.value.username
  const password = body.value.password
  const remember = body.value.remember
  if (token !== undefined && typeof token !== 'string')
    return invalidField(response, method, 'token')
  if (typeof username !== 'string') return invalidField(response, method, 'username')
  if (typeof password !== 'string') return invalidField(response, method, 'password')
  if (remember !== undefined && typeof remember !== 'boolean') {
    return invalidField(response, method, 'remember')
  }

  try {
    const result = await context.auth.setup(
      typeof token === 'string' ? token : undefined,
      username,
      password,
      requestSource(request),
      remember === true
    )
    try {
      await context.onSetupComplete?.()
    } catch (cause) {
      context.log?.('the hub did not start after owner setup', cause)
    }
    sendJson(response, method, 200, loginBody(request, result), {
      'set-cookie': context.auth.cookieHeader(result.token, result.maxAgeSeconds),
    })
  } catch (cause) {
    sendAuthFailure(response, method, cause)
  }
}

async function handlePassword(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string,
  user: PanelAuthUser
): Promise<void> {
  if (method !== 'POST') {
    response.setHeader('allow', 'POST')
    sendJson(response, method, 405, {
      error: { code: 'method_not_allowed', message: 'Use POST to change the password' },
    })
    return
  }
  if (!requireMutationHeader(request, response, method, true)) return
  const body = await readJsonBody(request)
  if (!body.ok) {
    sendJson(response, method, body.status, { error: { code: body.code, message: body.message } })
    return
  }
  if (!isRecord(body.value)) {
    sendJson(response, method, 400, {
      error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
    })
    return
  }
  const unknown = unknownFields(body.value, ['currentPassword', 'newPassword'])
  if (unknown) return invalidField(response, method, unknown)
  const currentPassword = body.value.currentPassword
  const newPassword = body.value.newPassword
  if (typeof currentPassword !== 'string') return invalidField(response, method, 'currentPassword')
  if (typeof newPassword !== 'string') return invalidField(response, method, 'newPassword')

  try {
    const result = await context.auth.changePassword(
      user.id,
      currentPassword,
      newPassword,
      context.auth.isRemembered(loginToken(request))
    )
    sendJson(response, method, 200, loginBody(request, result), {
      'set-cookie': context.auth.cookieHeader(result.token, result.maxAgeSeconds),
    })
  } catch (cause) {
    sendAuthFailure(response, method, cause)
  }
}

async function handleStore(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string
): Promise<void> {
  const registry = context.registry
  if (!registry) {
    sendJson(response, method, 503, {
      error: { code: 'registry_unavailable', message: 'The registry service is not available' },
    })
    return
  }

  if (method !== 'GET' && method !== 'HEAD') {
    response.setHeader('allow', 'GET, HEAD')
    sendJson(response, method, 405, {
      error: { code: 'method_not_allowed', message: 'The store is read-only' },
    })
    return
  }

  const refresh = booleanParam(
    new URL(request.url ?? '/', 'http://localhost').searchParams,
    'refresh'
  )
  if (refresh === 'invalid') {
    sendJson(response, method, 400, {
      error: { code: 'invalid_query', message: 'The refresh value must be true or false' },
    })
    return
  }

  try {
    sendJson(response, method, 200, await registry.catalog(refresh === true))
  } catch (cause) {
    const failure = readControlFailure(cause)
    if (failure) {
      sendJson(response, method, failure.status, {
        error: { code: failure.code, message: failure.message },
      })
      return
    }
    context.log?.('could not read the registry catalog', cause)
    sendJson(response, method, 500, {
      error: { code: 'store_failed', message: 'Could not read the registry catalog' },
    })
  }
}

async function handleInstall(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string,
  pathname: string
): Promise<void> {
  const install = context.install
  if (!install) {
    sendJson(response, method, 503, {
      error: { code: 'install_unavailable', message: 'Adapter setup is not available' },
    })
    return
  }

  try {
    if (pathname === INSTALL_PATH) {
      if (method === 'GET' || method === 'HEAD') {
        const refresh = booleanParam(
          new URL(request.url ?? '/', 'http://localhost').searchParams,
          'refresh'
        )
        if (refresh === 'invalid') {
          sendJson(response, method, 400, {
            error: { code: 'invalid_query', message: 'The refresh value must be true or false' },
          })
          return
        }
        sendJson(response, method, 200, await install.info(refresh === true))
        return
      }
      if (method !== 'POST') {
        response.setHeader('allow', 'GET, HEAD, POST')
        sendJson(response, method, 405, {
          error: { code: 'method_not_allowed', message: 'Use GET or POST for adapter setup' },
        })
        return
      }
      await startInstall(request, response, context)
      return
    }

    if (pathname === INSTALL_TARGETS_PATH) {
      if (method !== 'GET' && method !== 'HEAD') {
        response.setHeader('allow', 'GET, HEAD')
        sendJson(response, method, 405, {
          error: {
            code: 'method_not_allowed',
            message: 'The install targets endpoint is read-only',
          },
        })
        return
      }
      sendJson(response, method, 200, await install.targets())
      return
    }

    if (pathname === INSTALL_JOBS_PATH) {
      if (method !== 'POST') {
        response.setHeader('allow', 'POST')
        sendJson(response, method, 405, {
          error: { code: 'method_not_allowed', message: 'Use POST to start an adapter install' },
        })
        return
      }
      await startInstallJob(request, response, context, install)
      return
    }

    if (pathname.startsWith(INSTALL_JOBS_PREFIX)) {
      const id = decodeSegment(pathname.slice(INSTALL_JOBS_PREFIX.length))
      if (!id) {
        sendJson(response, method, 404, {
          error: { code: 'not_found', message: 'That adapter install job was not found' },
        })
        return
      }
      if (method === 'GET' || method === 'HEAD') {
        const job = install.job(id)
        if (!job) {
          sendJson(response, method, 404, {
            error: { code: 'not_found', message: 'That adapter install job was not found' },
          })
          return
        }
        sendJson(response, method, 200, job)
        return
      }
      if (method === 'DELETE') {
        if (!requireMutationHeader(request, response, method)) return
        if (!install.job(id)) {
          sendJson(response, method, 404, {
            error: { code: 'not_found', message: 'That adapter install job was not found' },
          })
          return
        }
        if (!install.cancel(id)) {
          sendJson(response, method, 404, {
            error: { code: 'not_found', message: 'That adapter install job is not running' },
          })
          return
        }
        sendJson(response, method, 200, { ok: true })
        return
      }
      response.setHeader('allow', 'GET, HEAD, DELETE')
      sendJson(response, method, 405, {
        error: {
          code: 'method_not_allowed',
          message: 'Use GET to read an adapter install job or DELETE to cancel it',
        },
      })
      return
    }

    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'Unknown adapter setup endpoint' },
    })
  } catch (cause) {
    const failure = readInstallFailure(cause) ?? readControlFailure(cause)
    if (failure) {
      sendJson(response, method, failure.status, {
        error: { code: failure.code, message: failure.message },
      })
      return
    }
    context.log?.('adapter setup failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'install_failed', message: 'Could not create the adapter setup' },
    })
  }
}

async function handleRegistries(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string,
  pathname: string
): Promise<void> {
  const registry = context.registry
  if (!registry) {
    sendJson(response, method, 503, {
      error: { code: 'registry_unavailable', message: 'The registry service is not available' },
    })
    return
  }

  const rest = pathname.slice(REGISTRIES_PATH.length)
  const parts = rest.split('/').filter(Boolean).map(decodeSegment)
  if (parts.some((part) => part === undefined)) {
    sendJson(response, method, 400, {
      error: { code: 'bad_request', message: 'Invalid registry source id' },
    })
    return
  }
  const [id, action] = parts as string[]

  try {
    if (!id) {
      if (method === 'GET' || method === 'HEAD') {
        const refresh = booleanParam(
          new URL(request.url ?? '/', 'http://localhost').searchParams,
          'refresh'
        )
        if (refresh === 'invalid') {
          sendJson(response, method, 400, {
            error: { code: 'invalid_query', message: 'The refresh value must be true or false' },
          })
          return
        }
        sendJson(response, method, 200, await registry.sources(refresh === true))
        return
      }
      if (method !== 'POST') {
        response.setHeader('allow', 'GET, HEAD, POST')
        sendJson(response, method, 405, {
          error: {
            code: 'method_not_allowed',
            message: 'Use GET to list sources or POST to add one',
          },
        })
        return
      }
      if (!requireMutationHeader(request, response, method, true)) return
      const body = await readJsonBody(request)
      if (!body.ok) return sendBodyFailure(response, method, body)
      if (!isRecord(body.value)) {
        return sendJson(response, method, 400, {
          error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
        })
      }
      const unknown = unknownFields(body.value, [
        'id',
        'url',
        'priority',
        'trusted',
        'enabled',
        'publicKey',
      ])
      if (unknown) return invalidField(response, method, unknown)
      const input = registrySourceInput(body.value, true)
      if (typeof input === 'string') return invalidField(response, method, input)
      sendJson(response, method, 200, await registry.addSource(input as PanelRegistrySourceInput))
      return
    }

    if (action === 'check') {
      if (method !== 'POST') {
        response.setHeader('allow', 'POST')
        sendJson(response, method, 405, {
          error: { code: 'method_not_allowed', message: 'Use POST to check a registry source' },
        })
        return
      }
      if (!requireMutationHeader(request, response, method, true)) return
      sendJson(response, method, 200, { source: await registry.checkSource(id, true) })
      return
    }

    if (!action && method === 'GET') {
      const result = await registry.sources(false)
      const source = result.sources.find((entry) => entry.id === id)
      if (!source) {
        sendJson(response, method, 404, {
          error: { code: 'registry_source_not_found', message: `No registry source named ${id}` },
        })
        return
      }
      sendJson(response, method, 200, { source, path: result.path })
      return
    }

    if (!action && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
      if (!requireMutationHeader(request, response, method, true)) return
      const body = await readJsonBody(request)
      if (!body.ok) return sendBodyFailure(response, method, body)
      if (!isRecord(body.value)) {
        return sendJson(response, method, 400, {
          error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
        })
      }
      const unknown = unknownFields(body.value, [
        'url',
        'priority',
        'trusted',
        'enabled',
        'publicKey',
      ])
      if (unknown) return invalidField(response, method, unknown)
      const input = registrySourceInput(body.value, false)
      if (typeof input === 'string') return invalidField(response, method, input)
      sendJson(response, method, 200, await registry.updateSource(id, input))
      return
    }

    if (!action && method === 'DELETE') {
      if (!requireMutationHeader(request, response, method, false)) return
      sendJson(response, method, 200, await registry.deleteSource(id))
      return
    }

    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'Unknown registry endpoint' },
    })
  } catch (cause) {
    const failure = readControlFailure(cause)
    if (failure) {
      sendJson(response, method, failure.status, {
        error: { code: failure.code, message: failure.message },
      })
      return
    }
    context.log?.('registry source request failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'registry_failed', message: 'Could not update the registry sources' },
    })
  }
}

type RegistrySourceInput = PanelRegistrySourceInput | Partial<PanelRegistrySourceInput>

/** Return the field name when a value is invalid. */
function registrySourceInput(
  value: Record<string, unknown>,
  requireId: boolean
): RegistrySourceInput | string {
  let id: string | undefined
  if (requireId) {
    if (typeof value.id !== 'string' || !value.id.trim()) return 'id'
    id = value.id.trim()
  }
  let url: string | undefined
  if (requireId || value.url !== undefined) {
    if (typeof value.url !== 'string' || !value.url.trim()) return 'url'
    url = value.url.trim()
  }
  let priority: number | undefined
  if (value.priority !== undefined) {
    if (typeof value.priority !== 'number' || !Number.isSafeInteger(value.priority)) {
      return 'priority'
    }
    priority = value.priority
  }
  for (const field of ['trusted', 'enabled'] as const) {
    if (value[field] !== undefined && typeof value[field] !== 'boolean') return field
  }
  if (
    value.publicKey !== undefined &&
    value.publicKey !== null &&
    typeof value.publicKey !== 'string'
  ) {
    return 'publicKey'
  }
  const source = {
    ...(requireId && id ? { id } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(priority !== undefined ? { priority } : {}),
    ...(typeof value.trusted === 'boolean' ? { trusted: value.trusted } : {}),
    ...(typeof value.enabled === 'boolean' ? { enabled: value.enabled } : {}),
    ...(value.publicKey === null ? { publicKey: null } : {}),
    ...(typeof value.publicKey === 'string' ? { publicKey: value.publicKey } : {}),
  }
  if (!requireId && Object.keys(source).length === 0) return 'url or a registry setting'
  return source as RegistrySourceInput
}

async function startInstall(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext
): Promise<void> {
  const method = request.method ?? 'POST'
  const controls = context.controls
  if (!controls) {
    sendJson(response, method, 503, {
      error: { code: 'controls_unavailable', message: 'Hub controls are not available' },
    })
    return
  }
  if (!requireMutationHeader(request, response, method, true)) return
  const body = await readJsonBody(request)
  if (!body.ok) return sendBodyFailure(response, method, body)
  if (!isRecord(body.value)) {
    sendJson(response, method, 400, {
      error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
    })
    return
  }
  const unknown = unknownFields(body.value, [
    'kind',
    'method',
    'transport',
    'wsUrl',
    'opencodeUrl',
    'harnessPath',
    'registryId',
    'forward',
  ])
  if (unknown) return invalidField(response, method, unknown)

  const kind = validateKind(body.value.kind)
  const installMethod = body.value.method
  if (installMethod !== undefined && !isAdapterInstallMethod(installMethod)) {
    return invalidField(response, method, 'method')
  }
  const transport = body.value.transport
  if (transport !== undefined && !isPanelHarnessSetupMode(transport)) {
    return invalidField(response, method, 'transport')
  }
  const wsUrl = body.value.wsUrl
  if (wsUrl !== undefined && typeof wsUrl !== 'string') {
    return invalidField(response, method, 'wsUrl')
  }
  const registryId = body.value.registryId
  if (registryId !== undefined && typeof registryId !== 'string') {
    return invalidField(response, method, 'registryId')
  }
  const forward = readForwardTarget(body.value.forward)
  if (forward === 'invalid') return invalidField(response, method, 'forward')
  const opencodeUrl = validateOpencodeUrl(body.value.opencodeUrl)
  const harnessPath = validateHarnessPath(body.value.harnessPath)
  const offer = await controls.createAdapterPairing({
    kind,
    ...(installMethod !== undefined ? { method: installMethod } : {}),
    ...(transport !== undefined ? { transport } : {}),
    ...(typeof wsUrl === 'string' && wsUrl.trim() ? { wsUrl: wsUrl.trim() } : {}),
    ...(opencodeUrl ? { opencodeUrl } : {}),
    ...(harnessPath ? { harnessPath } : {}),
    ...(typeof registryId === 'string' && registryId.trim()
      ? { registryId: registryId.trim() }
      : {}),
    ...(forward ? { forward } : {}),
  })
  sendJson(response, method, 200, offer)
}

const INSTALL_JOB_FIELDS = [
  'kind',
  'method',
  'pairingCode',
  'host',
  'container',
  'opencodeUrl',
  'harnessPath',
  'registryId',
] as const

type ParsedInstallJob = {
  input: AdapterInstallJobInput
  enrollId: string
}

async function startInstallJob(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  install: InstallService
): Promise<void> {
  const method = request.method ?? 'POST'
  if (!requireMutationHeader(request, response, method, true)) return
  const body = await readJsonBody(request)
  if (!body.ok) return sendBodyFailure(response, method, body)
  if (!isRecord(body.value)) {
    sendJson(response, method, 400, {
      error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
    })
    return
  }

  const parsed = parseInstallJobInput(body.value)
  if (typeof parsed === 'string') return invalidField(response, method, parsed)

  try {
    const job = await install.start(parsed.input)
    sendJson(response, method, 200, job)
  } catch (cause) {
    try {
      await context.controls?.cancelHarnessPairing(parsed.enrollId)
    } catch (cancelCause) {
      context.log?.('could not cancel adapter pairing after install failed to start', cancelCause)
    }
    throw cause
  }
}

function parseInstallJobInput(value: Record<string, unknown>): ParsedInstallJob | string {
  const unknown = unknownFields(value, [...INSTALL_JOB_FIELDS])
  if (unknown) return unknown

  const kind = validateKind(value.kind)
  const installMethod = value.method
  if (!isAdapterInstallMethod(installMethod)) return 'method'

  if (typeof value.pairingCode !== 'string' || !value.pairingCode.trim()) {
    throw new InstallRequestError(400, 'invalid_pairing_code', 'Enter a valid adapter pairing code')
  }
  const pairingCode = value.pairingCode.trim()
  const payload = parseHarnessPairingInput(pairingCode)
  if (!payload || payload.kind !== kind || payload.expiresAt <= Date.now()) {
    throw new InstallRequestError(
      400,
      'invalid_pairing_code',
      'The adapter pairing code is invalid or has expired'
    )
  }

  const opencodeUrl = validateOpencodeUrl(value.opencodeUrl)
  const harnessPath = validateHarnessPath(value.harnessPath)

  let registryId: string | undefined
  if (value.registryId !== undefined) {
    if (typeof value.registryId !== 'string') return 'registryId'
    registryId = value.registryId.trim() || undefined
  }

  let host: PanelInstallHostInput | undefined
  let container: string | undefined
  if (installMethod === 'ssh') {
    if (value.container !== undefined) return 'container'
    if (value.host === undefined) {
      throw new InstallRequestError(400, 'invalid_ssh_target', 'Choose an SSH host')
    }
    const parsedHost = readInstallHost(value.host)
    if (parsedHost === 'invalid') return 'host'
    validateSshTarget(parsedHost)
    host = parsedHost
  } else if (installMethod === 'docker') {
    if (value.host !== undefined) return 'host'
    container = validateDockerTarget(value.container).container
  } else {
    if (value.host !== undefined) return 'host'
    if (value.container !== undefined) return 'container'
  }

  return {
    enrollId: payload.enrollId,
    input: {
      kind,
      method: installMethod,
      pairingCode,
      ...(host ? { host } : {}),
      ...(container ? { container } : {}),
      ...(opencodeUrl ? { opencodeUrl } : {}),
      ...(harnessPath ? { harnessPath } : {}),
      ...(registryId ? { registryId } : {}),
    },
  }
}

function readInstallHost(value: unknown): PanelInstallHostInput | 'invalid' {
  if (!isRecord(value)) return 'invalid'
  const unknown = unknownFields(value, ['alias', 'hostname', 'user', 'port'])
  if (unknown) return 'invalid'
  const host: PanelInstallHostInput = {}
  for (const field of ['alias', 'hostname', 'user'] as const) {
    const entry = value[field]
    if (entry === undefined) continue
    if (typeof entry !== 'string') return 'invalid'
    host[field] = entry
  }
  const port = value.port
  if (port !== undefined) {
    if (typeof port !== 'number' || !Number.isInteger(port)) return 'invalid'
    host.port = port
  }
  return host
}

function readForwardTarget(value: unknown): PanelSshForwardTarget | undefined | 'invalid' {
  if (value === undefined) return undefined
  if (!isRecord(value)) return 'invalid'
  const unknown = unknownFields(value, ['alias', 'hostname', 'user', 'port', 'remotePort'])
  if (unknown) return 'invalid'
  const target: PanelSshForwardTarget = {}
  for (const field of ['alias', 'hostname', 'user'] as const) {
    const entry = value[field]
    if (entry === undefined) continue
    if (typeof entry !== 'string') return 'invalid'
    target[field] = entry
  }
  for (const field of ['port', 'remotePort'] as const) {
    const entry = value[field]
    if (entry === undefined) continue
    if (typeof entry !== 'number' || !Number.isInteger(entry)) return 'invalid'
    target[field] = entry
  }
  return target
}

function isPanelHarnessSetupMode(value: unknown): value is PanelHarnessSetupMode {
  return value === 'local' || value === 'relay' || value === 'docker' || value === 'forward'
}

async function handleHarness(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string,
  pathname: string
): Promise<void> {
  const controls = context.controls
  if (!controls) {
    sendJson(response, method, 503, {
      error: { code: 'controls_unavailable', message: 'Hub controls are not available' },
    })
    return
  }
  if (!requireMutationHeader(request, response, method, method === 'POST')) return

  const rest = pathname.slice(HARNESSES_PREFIX.length)
  const parts = rest.split('/').filter(Boolean).map(decodeSegment)
  if (parts.some((part) => part === undefined)) {
    sendJson(response, method, 400, {
      error: { code: 'bad_request', message: 'Invalid harness id' },
    })
    return
  }
  const [id, action] = parts as string[]

  try {
    if (method === 'POST' && id === 'pairings' && !action) {
      const body = await readJsonBody(request)
      if (!body.ok) return sendBodyFailure(response, method, body)
      if (!isRecord(body.value)) {
        return sendJson(response, method, 400, {
          error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
        })
      }
      sendJson(response, method, 200, await controls.createHarnessPairing(body.value))
      return
    }

    if (method === 'DELETE' && id === 'pairings' && action) {
      await controls.cancelHarnessPairing(action)
      sendJson(response, method, 200, { ok: true })
      return
    }

    if (method === 'POST' && id && action === 'test') {
      sendJson(response, method, 200, await controls.testHarness(id))
      return
    }

    if (method === 'POST' && id && action === 'update') {
      sendJson(response, method, 200, await controls.updateHarness(id))
      return
    }

    if (method === 'POST' && id && action === 'offline-alerts') {
      const body = await readJsonBody(request)
      if (!body.ok) return sendBodyFailure(response, method, body)
      if (!isRecord(body.value) || typeof body.value.enabled !== 'boolean') {
        return sendJson(response, method, 400, {
          error: { code: 'invalid_body', message: 'The request must name an enabled boolean' },
        })
      }
      sendJson(
        response,
        method,
        200,
        await controls.setHarnessOfflineAlerts(id, body.value.enabled)
      )
      return
    }

    if (method === 'POST' && id && action === 'forget') {
      sendJson(response, method, 200, await controls.forgetHarness(id))
      return
    }

    if (method === 'DELETE' && id && !action) {
      sendJson(response, method, 200, await controls.deleteHarness(id))
      return
    }

    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'Unknown harness endpoint' },
    })
  } catch (cause) {
    const failure = readControlFailure(cause)
    if (failure) {
      sendJson(response, method, failure.status, {
        error: { code: failure.code, message: failure.message },
      })
      return
    }
    context.log?.('harness control failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'harness_failed', message: 'Could not apply the harness change' },
    })
  }
}

async function handleSshLinks(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string,
  pathname: string
): Promise<void> {
  const controls = context.controls
  if (!controls) {
    sendJson(response, method, 503, {
      error: { code: 'controls_unavailable', message: 'Hub controls are not available' },
    })
    return
  }
  const sshLinks = controls.sshLinks
  if (!sshLinks) {
    sendJson(response, method, 503, {
      error: {
        code: 'ssh_links_unavailable',
        message: 'SSH host links are unavailable on this hub',
      },
    })
    return
  }

  const rest = pathname.slice(SSH_LINKS_PREFIX.length)
  const parts = rest.split('/').filter(Boolean).map(decodeSegment)
  if (parts.some((part) => part === undefined)) {
    sendJson(response, method, 400, {
      error: { code: 'bad_request', message: 'Invalid SSH link path' },
    })
    return
  }
  const segments = parts as string[]

  try {
    if (segments.length === 0) {
      if (method === 'GET' || method === 'HEAD') {
        sendJson(response, method, 200, sshLinks.list())
        return
      }
      if (method !== 'POST') {
        response.setHeader('allow', 'GET, HEAD, POST')
        sendJson(response, method, 405, {
          error: {
            code: 'method_not_allowed',
            message: 'Use GET to list SSH links or POST to create one',
          },
        })
        return
      }
      if (!requireMutationHeader(request, response, method, true)) return
      const body = await readJsonBody(request)
      if (!body.ok) return sendBodyFailure(response, method, body)
      if (!isRecord(body.value)) {
        return sendJson(response, method, 400, {
          error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
        })
      }
      const unknown = unknownFields(body.value, [
        'name',
        'alias',
        'hostname',
        'user',
        'port',
        'remotePort',
      ])
      if (unknown) return invalidField(response, method, unknown)
      validateSshLinkCreate(body.value)
      sendJson(response, method, 200, await sshLinks.create(body.value as PanelSshLinkInput))
      return
    }

    if (segments.length === 1) {
      const id = validateLinkId(segments[0] ?? '')
      if (method === 'GET' || method === 'HEAD') {
        const link = sshLinks.list().links.find((entry) => entry.id === id)
        if (!link) {
          sendJson(response, method, 404, {
            error: { code: 'ssh_link_not_found', message: 'That SSH host link no longer exists' },
          })
          return
        }
        sendJson(response, method, 200, { link })
        return
      }
      if (method === 'PATCH') {
        if (!requireMutationHeader(request, response, method, true)) return
        const body = await readJsonBody(request)
        if (!body.ok) return sendBodyFailure(response, method, body)
        if (!isRecord(body.value)) {
          return sendJson(response, method, 400, {
            error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
          })
        }
        const unknown = unknownFields(body.value, [
          'name',
          'alias',
          'hostname',
          'user',
          'port',
          'remotePort',
        ])
        if (unknown) return invalidField(response, method, unknown)
        validateSshLinkUpdate(body.value)
        sendJson(response, method, 200, await sshLinks.update(id, body.value as PanelSshLinkUpdate))
        return
      }
      if (method === 'DELETE') {
        if (!requireMutationHeader(request, response, method)) return
        sendJson(response, method, 200, await sshLinks.remove(id))
        return
      }
      response.setHeader('allow', 'GET, HEAD, PATCH, DELETE')
      sendJson(response, method, 405, {
        error: {
          code: 'method_not_allowed',
          message: 'Use PATCH to edit an SSH link or DELETE to remove it',
        },
      })
      return
    }

    const id = validateLinkId(segments[0] ?? '')
    if (segments.length === 2) {
      const action = segments[1]
      if (action === 'logs') {
        if (method !== 'GET' && method !== 'HEAD') {
          response.setHeader('allow', 'GET, HEAD')
          sendJson(response, method, 405, {
            error: {
              code: 'method_not_allowed',
              message: 'The SSH link logs endpoint is read-only',
            },
          })
          return
        }
        const url = new URL(request.url ?? '/', 'http://localhost')
        const query = sshLinkLogQuery(url.searchParams)
        if ('message' in query) {
          sendJson(response, method, 400, {
            error: { code: 'invalid_query', message: query.message },
          })
          return
        }
        sendJson(response, method, 200, await sshLinks.logs(id, query.value))
        return
      }
      if (action === 'open' || action === 'close' || action === 'refresh') {
        if (method !== 'POST') {
          response.setHeader('allow', 'POST')
          sendJson(response, method, 405, {
            error: { code: 'method_not_allowed', message: `Use POST to ${action} an SSH link` },
          })
          return
        }
        if (!requireMutationHeader(request, response, method, true)) return
        const result =
          action === 'open'
            ? await sshLinks.open(id)
            : action === 'close'
              ? await sshLinks.close(id)
              : await sshLinks.refresh(id)
        sendJson(response, method, 200, result)
        return
      }
      sendJson(response, method, 404, {
        error: { code: 'not_found', message: 'Unknown SSH link endpoint' },
      })
      return
    }

    if (segments.length === 4 && segments[1] === 'adapters' && segments[3] !== undefined) {
      const harnessId = segments[2] ?? ''
      const action = segments[3]
      if (action !== 'start' && action !== 'stop') {
        sendJson(response, method, 404, {
          error: { code: 'not_found', message: 'Unknown SSH link adapter endpoint' },
        })
        return
      }
      if (method !== 'POST') {
        response.setHeader('allow', 'POST')
        sendJson(response, method, 405, {
          error: {
            code: 'method_not_allowed',
            message: `Use POST to ${action} a managed adapter`,
          },
        })
        return
      }
      if (!requireMutationHeader(request, response, method, true)) return
      const result =
        action === 'start'
          ? await sshLinks.startAdapter(id, harnessId)
          : await sshLinks.stopAdapter(id, harnessId)
      sendJson(response, method, 200, result)
      return
    }

    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'Unknown SSH link endpoint' },
    })
  } catch (cause) {
    const failure = readControlFailure(cause)
    if (failure) {
      sendJson(response, method, failure.status, {
        error: { code: failure.code, message: failure.message },
      })
      return
    }
    context.log?.('ssh link request failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'ssh_link_failed', message: 'Could not complete the SSH link request' },
    })
  }
}

const MAX_SSH_LINK_LOG_QUERY_LENGTH = 500

function sshLinkLogQuery(
  params: URLSearchParams
): { value: PanelSshLinkLogQuery } | { message: string } {
  const value: PanelSshLinkLogQuery = {}
  const source = params.get('source')
  if (source !== null) {
    if (source !== 'link' && source !== 'adapter') {
      return { message: 'The log source must be link or adapter' }
    }
    value.source = source
  }
  const harnessId = params.get('harnessId')
  if (harnessId !== null) {
    const trimmed = harnessId.trim()
    if (!trimmed || trimmed.length > 128) return { message: 'Invalid harnessId' }
    value.harnessId = trimmed
  }
  const limit = params.get('limit')
  if (limit !== null) {
    if (!/^\d+$/.test(limit)) return { message: 'Invalid limit' }
    const parsed = Number(limit)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_SSH_LINK_LOG_QUERY_LENGTH) {
      return { message: `Limit must be between 1 and ${MAX_SSH_LINK_LOG_QUERY_LENGTH}` }
    }
    value.limit = parsed
  }
  return { value }
}

async function handleDevices(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string,
  pathname: string
): Promise<void> {
  const controls = context.controls
  if (!controls) {
    sendJson(response, method, 503, {
      error: { code: 'controls_unavailable', message: 'Hub controls are not available' },
    })
    return
  }

  if (pathname === `${DEVICES_PREFIX}/pairings`) {
    if (method !== 'POST') {
      response.setHeader('allow', 'POST')
      sendJson(response, method, 405, {
        error: { code: 'method_not_allowed', message: 'Use POST to create a browser pairing code' },
      })
      return
    }
    if (!requireMutationHeader(request, response, method, true)) return
    const body = await readJsonBody(request)
    if (!body.ok) return sendBodyFailure(response, method, body)
    if (!isRecord(body.value)) {
      return sendJson(response, method, 400, {
        error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
      })
    }
    const unknown = unknownFields(body.value, ['localOnly'])
    if (unknown) return invalidField(response, method, unknown)
    if ('localOnly' in body.value && typeof body.value.localOnly !== 'boolean') {
      return invalidField(response, method, 'localOnly')
    }
    try {
      sendJson(response, method, 200, await controls.createDevicePairing(body.value))
    } catch (cause) {
      const failure = readControlFailure(cause)
      if (failure) {
        sendJson(response, method, failure.status, {
          error: { code: failure.code, message: failure.message },
        })
        return
      }
      context.log?.('browser pairing failed', cause)
      sendJson(response, method, 500, {
        error: { code: 'pairing_failed', message: 'Could not create the browser pairing code' },
      })
    }
    return
  }

  if (pathname.startsWith(`${DEVICES_PREFIX}/pairings/`)) {
    const pairingId = decodeSegment(pathname.slice(`${DEVICES_PREFIX}/pairings/`.length))
    if (!pairingId) {
      sendJson(response, method, 404, {
        error: { code: 'not_found', message: 'Unknown pairing code' },
      })
      return
    }
    if (method !== 'DELETE') {
      response.setHeader('allow', 'DELETE')
      sendJson(response, method, 405, {
        error: { code: 'method_not_allowed', message: 'Use DELETE to cancel a pairing code' },
      })
      return
    }
    if (!requireMutationHeader(request, response, method)) return
    controls.cancelDevicePairing(pairingId)
    sendJson(response, method, 200, { ok: true })
    return
  }

  const rest = pathname.startsWith(`${DEVICES_PREFIX}/`)
    ? pathname.slice(DEVICES_PREFIX.length + 1)
    : ''
  const parts = rest.split('/')
  let id: string
  let action: string | undefined
  try {
    id = parts[0] ? decodeURIComponent(parts[0]) : ''
    action = parts[1] ? decodeURIComponent(parts[1]) : undefined
  } catch {
    sendJson(response, method, 400, {
      error: { code: 'bad_request', message: 'Invalid device path' },
    })
    return
  }
  if (!id || id.includes('/') || parts.length > 2 || (action && action !== 'purge')) {
    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'Unknown device endpoint' },
    })
    return
  }

  if (action === 'purge') {
    if (method !== 'POST') {
      response.setHeader('allow', 'POST')
      sendJson(response, method, 405, {
        error: { code: 'method_not_allowed', message: 'Use POST to purge a revoked device' },
      })
      return
    }
    if (!requireMutationHeader(request, response, method)) return
    try {
      const device = controls.purgeDevice(id)
      if (!device) {
        sendJson(response, method, 404, {
          error: { code: 'not_found', message: 'That device no longer exists' },
        })
        return
      }
      sendJson(response, method, 200, { id: device.id })
    } catch (cause) {
      const failure = readControlFailure(cause)
      if (failure) {
        sendJson(response, method, failure.status, {
          error: { code: failure.code, message: failure.message },
        })
        return
      }
      context.log?.('device purge failed', cause)
      sendJson(response, method, 500, {
        error: { code: 'device_purge_failed', message: 'Could not delete the device record' },
      })
    }
    return
  }

  if (method === 'PATCH') {
    if (!requireMutationHeader(request, response, method, true)) return

    const body = await readJsonBody(request)
    if (!body.ok) {
      sendJson(response, method, body.status, { error: { code: body.code, message: body.message } })
      return
    }
    if (!isRecord(body.value)) {
      sendJson(response, method, 400, {
        error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
      })
      return
    }
    const unknown = unknownFields(body.value, ['alias'])
    if (unknown) return invalidField(response, method, unknown)
    if (!('alias' in body.value)) return invalidField(response, method, 'alias')

    const value = body.value.alias
    if (value !== null && typeof value !== 'string') {
      return invalidField(response, method, 'alias')
    }
    if (typeof value === 'string' && value.trim().length > MAX_DEVICE_ALIAS_LENGTH) {
      sendJson(response, method, 400, {
        error: {
          code: 'invalid_body',
          message: `Device aliases may be at most ${MAX_DEVICE_ALIAS_LENGTH} characters`,
        },
      })
      return
    }

    const device = controls.setDeviceAlias(id, value)
    if (!device) {
      sendJson(response, method, 404, {
        error: { code: 'not_found', message: 'That device no longer exists' },
      })
      return
    }
    sendJson(response, method, 200, { id: device.id, alias: device.alias })
    return
  }

  if (method !== 'DELETE') {
    response.setHeader('allow', 'PATCH, DELETE')
    sendJson(response, method, 405, {
      error: {
        code: 'method_not_allowed',
        message: 'Use PATCH to rename or DELETE to revoke a device',
      },
    })
    return
  }

  if (!requireMutationHeader(request, response, method)) return
  const device = controls.revokeDevice(id)
  if (!device) {
    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'That device no longer exists' },
    })
    return
  }
  sendJson(response, method, 200, { id: device.id })
}

const MAX_RELAY_TOKEN_LENGTH = 4_096
const MAX_RELAY_URL_LENGTH = 2_048

async function handleRelay(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string,
  pathname: string
): Promise<void> {
  const controls = context.controls
  if (!controls) {
    sendJson(response, method, 503, {
      error: { code: 'controls_unavailable', message: 'Hub controls are not available' },
    })
    return
  }

  try {
    if (pathname === RELAY_ROOM_PATH) {
      if (method !== 'POST') {
        response.setHeader('allow', 'POST')
        sendJson(response, method, 405, {
          error: {
            code: 'method_not_allowed',
            message: 'Use POST to regenerate the relay room',
          },
        })
        return
      }
      if (!requireMutationHeader(request, response, method)) return
      const result = await controls.regenerateRelayRoom()
      sendJson(response, method, 200, result)
      return
    }

    if (method === 'DELETE') {
      if (!requireMutationHeader(request, response, method)) return
      const result = await controls.clearRelay()
      sendJson(response, method, 200, result)
      return
    }

    if (method !== 'POST') {
      response.setHeader('allow', 'POST, DELETE')
      sendJson(response, method, 405, {
        error: {
          code: 'method_not_allowed',
          message: 'Use POST to save the relay or DELETE to clear it',
        },
      })
      return
    }

    if (!requireMutationHeader(request, response, method, true)) return
    const body = await readJsonBody(request)
    if (!body.ok) {
      sendBodyFailure(response, method, body)
      return
    }
    if (!isRecord(body.value)) {
      sendJson(response, method, 400, {
        error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
      })
      return
    }
    const unknown = unknownFields(body.value, ['url', 'agentToken'])
    if (unknown) return invalidField(response, method, unknown)

    const update: PanelRelayUpdate = {}
    if ('url' in body.value) {
      const value = body.value.url
      if (typeof value !== 'string' || value.length > MAX_RELAY_URL_LENGTH) {
        return invalidField(response, method, 'url')
      }
      update.url = value
    }
    if ('agentToken' in body.value) {
      const value = body.value.agentToken
      if (typeof value !== 'string' || !value.trim() || value.length > MAX_RELAY_TOKEN_LENGTH) {
        return invalidField(response, method, 'agentToken')
      }
      update.agentToken = value
    }
    if (Object.keys(update).length === 0) {
      return invalidField(response, method, 'url or agentToken')
    }

    const result = await controls.updateRelay(update)
    sendJson(response, method, 200, result)
  } catch (cause) {
    const failure = readControlFailure(cause)
    if (failure) {
      sendJson(response, method, failure.status, {
        error: { code: failure.code, message: failure.message },
      })
      return
    }
    context.log?.('panel relay mutation failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'relay_mutation_failed', message: 'Could not apply the relay change' },
    })
  }
}

async function handleMutation(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  pathname: string
): Promise<void> {
  const method = request.method ?? 'POST'

  if (pathname === API_PATH) {
    response.setHeader('allow', 'GET, HEAD')
    sendJson(response, method, 405, {
      error: { code: 'method_not_allowed', message: 'The status endpoint is read-only' },
    })
    return
  }

  const kind =
    pathname === FEATURES_PATH
      ? 'features'
      : pathname === AGENT_PATH
        ? 'agent'
        : pathname === MONITORING_PATH
          ? 'monitoring'
          : pathname === SYNC_PATH
            ? 'sync'
            : pathname === ORCHESTRATION_PATH
              ? 'orchestration'
              : pathname === HISTORY_PATH
                ? 'history'
                : pathname === PUSH_PATH
                  ? 'push'
                  : pathname === CONFIG_PATH
                    ? 'config'
                    : undefined
  if (!kind) {
    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'Unknown panel endpoint' },
    })
    return
  }

  const controls = context.controls
  if (!controls) {
    sendJson(response, method, 503, {
      error: { code: 'controls_unavailable', message: 'Hub controls are not available' },
    })
    return
  }

  if (!requireMutationHeader(request, response, method, true)) return

  const body = await readJsonBody(request)
  if (!body.ok) {
    sendJson(response, method, body.status, { error: { code: body.code, message: body.message } })
    return
  }
  if (!isRecord(body.value)) {
    sendJson(response, method, 400, {
      error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
    })
    return
  }

  try {
    let updated
    if (kind === 'features') {
      const unknown = unknownFields(body.value, ['feature', 'enabled'])
      if (unknown) return invalidField(response, method, unknown)
      const feature = body.value.feature
      if (typeof feature !== 'string' || !FEATURE_NAMES.includes(feature as PanelFeatureName)) {
        return invalidField(response, method, 'feature')
      }
      if (typeof body.value.enabled !== 'boolean') {
        return invalidField(response, method, 'enabled')
      }
      updated = await controls.setFeature(feature as PanelFeatureName, body.value.enabled)
    } else if (kind === 'agent') {
      const unknown = unknownFields(body.value, ['stopped'])
      if (unknown) return invalidField(response, method, unknown)
      if (typeof body.value.stopped !== 'boolean') {
        return invalidField(response, method, 'stopped')
      }
      updated = await controls.setStopped(body.value.stopped)
    } else if (kind === 'monitoring') {
      const unknown = unknownFields(body.value, ['enabled'])
      if (unknown) return invalidField(response, method, unknown)
      if (typeof body.value.enabled !== 'boolean') {
        return invalidField(response, method, 'enabled')
      }
      updated = await controls.setMonitoring(body.value.enabled)
    } else if (kind === 'orchestration') {
      const unknown = unknownFields(body.value, ['enabled'])
      if (unknown) return invalidField(response, method, unknown)
      if (typeof body.value.enabled !== 'boolean') {
        return invalidField(response, method, 'enabled')
      }
      updated = await controls.setOrchestration(body.value.enabled)
    } else if (kind === 'history') {
      const unknown = unknownFields(body.value, ['enabled', 'archiveSealDays', 'retentionDays'])
      if (unknown) return invalidField(response, method, unknown)
      const update: PanelHistoryUpdate = {}
      if ('enabled' in body.value) {
        if (typeof body.value.enabled !== 'boolean') {
          return invalidField(response, method, 'enabled')
        }
        update.enabled = body.value.enabled
      }
      for (const field of ['archiveSealDays', 'retentionDays'] as const) {
        if (!(field in body.value)) continue
        const value = body.value[field]
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
          return invalidField(response, method, field)
        }
        update[field] = value
      }
      if (Object.keys(update).length === 0) {
        return invalidField(response, method, 'enabled, archiveSealDays, or retentionDays')
      }
      updated =
        Object.keys(update).length === 1 && update.enabled !== undefined
          ? await controls.setHistory(update.enabled)
          : await controls.setHistory(update)
    } else if (kind === 'push') {
      const unknown = unknownFields(body.value, ['action'])
      if (unknown) return invalidField(response, method, unknown)
      const action = body.value.action
      if (action !== 'reload' && action !== 'reset') {
        return invalidField(response, method, 'action')
      }
      const storage =
        action === 'reset' ? controls.resetPushStorage() : controls.reloadPushStorage()
      sendJson(response, method, 200, { storage })
      return
    } else if (kind === 'config') {
      const unknown = unknownFields(body.value, [
        'localAccess',
        'localBindHost',
        'pairingBaseUrl',
        'vapidSubject',
      ])
      if (unknown) return invalidField(response, method, unknown)

      const update: PanelConfigUpdate = {}
      if ('localAccess' in body.value) {
        const value = body.value.localAccess
        if (value !== 'loopback' && value !== 'docker' && value !== 'lan' && value !== 'custom') {
          return invalidField(response, method, 'localAccess')
        }
        update.localAccess = value
      }
      if ('localBindHost' in body.value) {
        const value = body.value.localBindHost
        if (value !== null && typeof value !== 'string') {
          return invalidField(response, method, 'localBindHost')
        }
        update.localBindHost = value
      }
      if ('pairingBaseUrl' in body.value) {
        const value = body.value.pairingBaseUrl
        if (value !== null && typeof value !== 'string') {
          return invalidField(response, method, 'pairingBaseUrl')
        }
        update.pairingBaseUrl = value
      }
      if ('vapidSubject' in body.value) {
        const value = body.value.vapidSubject
        if (value !== null && typeof value !== 'string') {
          return invalidField(response, method, 'vapidSubject')
        }
        update.vapidSubject = value
      }
      if (Object.keys(update).length === 0) {
        return invalidField(
          response,
          method,
          'localAccess, localBindHost, pairingBaseUrl, or vapidSubject'
        )
      }

      const config = await controls.updateConfig(update)
      sendJson(response, method, 200, { config })
      return
    } else {
      const unknown = unknownFields(body.value, ['enabled', 'intervalMs'])
      if (unknown) return invalidField(response, method, unknown)
      if (typeof body.value.enabled !== 'boolean') {
        return invalidField(response, method, 'enabled')
      }
      if (!isSyncIntervalMs(body.value.intervalMs)) {
        return invalidField(response, method, 'intervalMs')
      }
      updated = await controls.setSync({
        enabled: body.value.enabled,
        intervalMs: body.value.intervalMs,
      })
    }

    const payload: PanelMutationResponse = { controls: updated }
    sendJson(response, method, 200, payload)
  } catch (cause) {
    const failure = readControlFailure(cause)
    if (failure) {
      sendJson(response, method, failure.status, {
        error: { code: failure.code, message: failure.message },
      })
      return
    }
    context.log?.('panel mutation failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'mutation_failed', message: 'Could not apply the hub change' },
    })
  }
}

function decodeHistoryThread(value: string): string | undefined {
  if (!value || value.includes('/') || value.includes('\0') || value.length > 200) return undefined
  try {
    const decoded = decodeURIComponent(value)
    return decoded && !decoded.includes('/') && decoded.length <= 200 ? decoded : undefined
  } catch {
    return undefined
  }
}

async function handleHistoryClear(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
  method: string,
  pathThreadID?: string
): Promise<void> {
  if (method !== 'POST' && method !== 'DELETE') {
    response.setHeader('allow', 'POST, DELETE')
    sendJson(response, method, 405, {
      error: { code: 'method_not_allowed', message: 'Use POST to clear retained history' },
    })
    return
  }
  if (method === 'POST') {
    if (!requireMutationHeader(request, response, method, true)) return
  } else if (!requireMutationHeader(request, response, method)) {
    return
  }

  let threadID = pathThreadID
  if (method === 'POST') {
    const body = await readJsonBody(request)
    if (!body.ok) return sendBodyFailure(response, method, body)
    if (!isRecord(body.value)) {
      sendJson(response, method, 400, {
        error: { code: 'invalid_body', message: 'The request body must be a JSON object' },
      })
      return
    }
    const unknown = unknownFields(body.value, ['threadID'])
    if (unknown) return invalidField(response, method, unknown)
    if ('threadID' in body.value) {
      const value = body.value.threadID
      if (typeof value !== 'string' || !value.trim() || value.length > 200 || value.includes('/')) {
        return invalidField(response, method, 'threadID')
      }
      threadID = value.trim()
    }
  }

  const controls = context.controls
  if (!controls) {
    sendJson(response, method, 503, {
      error: { code: 'controls_unavailable', message: 'Hub controls are not available' },
    })
    return
  }
  if (typeof controls.clearHistory !== 'function') {
    sendJson(response, method, 503, {
      error: {
        code: 'history_unavailable',
        message: 'Retained history is unavailable on this hub',
      },
    })
    return
  }

  try {
    sendJson(response, method, 200, await controls.clearHistory(threadID))
  } catch (cause) {
    const failure = readControlFailure(cause)
    if (failure) {
      sendJson(response, method, failure.status, {
        error: { code: failure.code, message: failure.message },
      })
      return
    }
    context.log?.('panel history clear failed', cause)
    sendJson(response, method, 500, {
      error: { code: 'history_clear_failed', message: 'Could not clear retained history' },
    })
  }
}

function requireMutationHeader(
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  requireJson = false
): boolean {
  if (request.headers[PANEL_HEADER] !== '1') {
    sendJson(response, method, 403, {
      error: {
        code: 'missing_panel_header',
        message: `Mutations require the ${PANEL_HEADER}: 1 request header`,
      },
    })
    return false
  }
  if (requireJson && !isJsonContentType(request.headers['content-type'])) {
    sendJson(response, method, 415, {
      error: { code: 'unsupported_media_type', message: 'Use content-type: application/json' },
    })
    return false
  }
  return true
}

function sendAuthFailure(response: ServerResponse, method: string, cause: unknown): void {
  if (cause instanceof PanelAuthError) {
    sendJson(
      response,
      method,
      cause.status,
      { error: { code: cause.code, message: cause.message } },
      cause.retryAfter ? { 'retry-after': String(cause.retryAfter) } : undefined
    )
    return
  }
  sendJson(response, method, 500, {
    error: { code: 'auth_failed', message: 'Could not complete the sign-in request' },
  })
}

function authInfo(user: PanelAuthUser): PanelAuthInfo {
  return { username: user.username, role: user.role }
}

/** The cookie for the served panel, or a bearer token from the tunnel bridge. */
function loginToken(request: IncomingMessage): string | undefined {
  return (
    PanelAuth.readCookie(request.headers.cookie) ??
    PanelAuth.readBearer(request.headers.authorization)
  )
}

function tunneled(request: IncomingMessage): boolean {
  return request.headers[TUNNEL_HEADER] === 'tunnel'
}

/**
 * A tunnel carries the login as a token because its cookie belongs to the
 * panel origin. The served panel keeps its cookie-only response.
 */
function loginBody(
  request: IncomingMessage,
  result: PanelLoginResult
): { user: PanelAuthUser; loginToken?: string; remember?: boolean } {
  return tunneled(request)
    ? { user: result.user, loginToken: result.token, remember: result.remember }
    : { user: result.user }
}

function requestSource(request: IncomingMessage): string {
  return request.socket.remoteAddress ?? 'unknown'
}

function invalidField(response: ServerResponse, method: string, field: string): void {
  sendJson(response, method, 400, {
    error: { code: 'invalid_body', message: `Invalid or unknown field: ${field}` },
  })
}

function sendBodyFailure(
  response: ServerResponse,
  method: string,
  body: Extract<Awaited<ReturnType<typeof readJsonBody>>, { ok: false }>
): void {
  sendJson(response, method, body.status, {
    error: { code: body.code, message: body.message },
  })
}

function unknownFields(body: Record<string, unknown>, allowed: string[]): string | undefined {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) return key
  }
  return undefined
}

function isJsonContentType(value: string | string[] | undefined): boolean {
  if (typeof value !== 'string') return false
  return value.split(';')[0]?.trim().toLowerCase() === 'application/json'
}

type JsonBody =
  { ok: true; value: unknown } | { ok: false; status: number; code: string; message: string }

async function readJsonBody(request: IncomingMessage): Promise<JsonBody> {
  const declared = Number.parseInt(request.headers['content-length'] ?? '', 10)
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return {
      ok: false,
      status: 413,
      code: 'body_too_large',
      message: `The request body may be at most ${MAX_BODY_BYTES} bytes`,
    }
  }

  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    total += buffer.byteLength
    if (total > MAX_BODY_BYTES) {
      return {
        ok: false,
        status: 413,
        code: 'body_too_large',
        message: `The request body may be at most ${MAX_BODY_BYTES} bytes`,
      }
    }
    chunks.push(buffer)
  }

  try {
    return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown }
  } catch {
    return { ok: false, status: 400, code: 'invalid_json', message: 'The request body is not JSON' }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function decodeSegment(value: string): string | undefined {
  try {
    const decoded = decodeURIComponent(value)
    return decoded && decoded.length <= 128 && !decoded.includes('/') ? decoded : undefined
  } catch {
    return undefined
  }
}

function backendTokenMatches(request: IncomingMessage, expected: string): boolean {
  const supplied = request.headers[PANEL_BACKEND_TOKEN_HEADER]
  if (typeof supplied !== 'string' || !supplied) return false
  const actual = Buffer.from(supplied)
  const wanted = Buffer.from(expected)
  return actual.length === wanted.length && timingSafeEqual(actual, wanted)
}

function sendJson(
  response: ServerResponse,
  method: string | undefined,
  status: number,
  body: unknown,
  headers?: Record<string, string>
): void {
  const text = JSON.stringify(body)
  response.statusCode = status
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.setHeader('cache-control', 'no-store')
  response.setHeader('content-length', Buffer.byteLength(text))
  for (const [name, value] of Object.entries(headers ?? {})) response.setHeader(name, value)
  response.end(method === 'HEAD' ? undefined : text)
}

function listen(server: Server, host: string, port: number): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const onError = (cause: Error) => {
      server.off('listening', onListening)
      reject(cause)
    }
    const onListening = () => {
      server.off('error', onError)
      resolvePromise()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, host)
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolvePromise) => {
    server.close(() => resolvePromise())
    server.closeAllConnections()
  })
}

function formatHost(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
}

function isContainerized(): boolean {
  const value = process.env.CLARA_SERVER_CONTAINER?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}
