import { OpenCode } from '@opencode/client'
import type { OpenCodeClient as SdkOpenCodeClient } from '@opencode/client'
import { AdapterError } from './errors.ts'

export type OpenCodeProbe = {
  ok: boolean
  version?: string
  status?: number
  latencyMs: number
  code: 'ok' | 'timeout' | 'auth' | 'http' | 'unreachable'
  message?: string
}

/** The OpenCode server currently backing adapter requests. */
export type OpenCodeBackend = {
  mode: 'configured' | 'service' | 'managed'
  url: string
  pid?: number
}

/** Emitted when the active OpenCode gateway becomes ready or is replaced. */
export type OpenCodeBackendChange = {
  generation: number
  previous: OpenCodeBackend | undefined
  current: OpenCodeBackend
}

export type OpenCodeBackendChangeListener = (change: OpenCodeBackendChange) => void

export type OpenCodeGatewayOptions = {
  url: string
  username?: string
  password?: string
  fetch?: typeof globalThis.fetch
  mode?: OpenCodeBackend['mode']
  pid?: number
}

/** The access surface handlers, git, and retract need from a gateway or service. */
export interface OpenCodeAccess {
  readonly client: SdkOpenCodeClient
  /** The active OpenCode backend, or undefined while a managed server is down. */
  readonly activeBackend: OpenCodeBackend | undefined
  /** Subscribe to active gateway changes. Returns an unsubscribe function. */
  onBackendChange(listener: OpenCodeBackendChangeListener): () => void
  probe(timeoutMs?: number, options?: { start?: boolean }): Promise<OpenCodeProbe>
  reload(timeoutMs?: number): Promise<void>
  /** Raw usage limits, or undefined when this server has no such route. */
  usageLimits(input: { directory?: string; signal?: AbortSignal }): Promise<unknown>
}

const USAGE_LIMITS_TIMEOUT_MS = 16_000

const NOT_FOUND_TAGS = new Set([
  'AgentNotFoundError',
  'CommandNotFoundError',
  'FileNotFoundError',
  'FormNotFoundError',
  'IntegrationAttemptNotFoundError',
  'IntegrationMethodNotFoundError',
  'IntegrationNotFoundError',
  'LocationNotFoundError',
  'McpServerNotFoundError',
  'MessageNotFoundError',
  'PermissionNotFoundError',
  'PermissionSavedNotFoundError',
  'ProjectNotFoundError',
  'ProviderNotFoundError',
  'PtyNotFoundError',
  'SessionNotFoundError',
  'ShellNotFoundError',
  'SkillNotFoundError',
])

const CONFLICT_TAGS = new Set([
  'ConflictError',
  'FormAlreadySettledError',
  'SessionBusyError',
  'WorktreeError',
])

const BAD_REQUEST_TAGS = new Set([
  'FormInvalidAnswerError',
  'InvalidCursorError',
  'InvalidRequestError',
])

const SERVER_TAGS = new Set([
  'CommandExecutionError',
  'RpcError',
  'RpcInternalError',
  'UnknownError',
])

/** The adapter's OpenCode access point. The SDK owns routes, types, and SSE parsing. */
export class OpenCodeGateway implements OpenCodeAccess {
  readonly client: SdkOpenCodeClient
  private readonly backend: OpenCodeBackend
  private readonly headers: Record<string, string>
  private readonly fetch: typeof globalThis.fetch | undefined

  constructor(options: OpenCodeGatewayOptions) {
    const username = options.username || 'opencode'
    const url = options.url.replace(/\/+$/, '')
    this.backend = {
      mode: options.mode ?? 'configured',
      url,
      ...(options.pid !== undefined ? { pid: options.pid } : {}),
    }
    this.headers = options.password
      ? {
          authorization: `Basic ${Buffer.from(`${username}:${options.password}`).toString('base64')}`,
        }
      : {}
    this.fetch = options.fetch
    this.client = OpenCode.make({
      baseUrl: url,
      ...(options.password ? { headers: this.headers } : {}),
      ...(options.fetch ? { fetch: options.fetch } : {}),
    })
  }

  get activeBackend(): OpenCodeBackend {
    return { ...this.backend }
  }

  onBackendChange(_listener: OpenCodeBackendChangeListener): () => void {
    return () => undefined
  }

  async reload(timeoutMs = 5_000): Promise<void> {
    try {
      await this.client.location.reload({ signal: AbortSignal.timeout(timeoutMs) })
    } catch (cause) {
      const status = errorStatus(cause)
      throw new Error(
        status
          ? `OpenCode reload failed (${status})`
          : `OpenCode reload failed: ${errorMessage(cause)}`,
        { cause }
      )
    }
  }

  /**
   * OpenCode's usage route is experimental, so it is requested directly to
   * treat the 404 from an older server as "not supported" instead of an error.
   */
  async usageLimits(input: { directory?: string; signal?: AbortSignal }): Promise<unknown> {
    const url = new URL(`${this.backend.url}/api/experimental/usage/limits`)
    if (input.directory) url.searchParams.set('location[directory]', input.directory)
    const timeout = AbortSignal.timeout(USAGE_LIMITS_TIMEOUT_MS)
    const response = await (this.fetch ?? globalThis.fetch)(url, {
      headers: this.headers,
      signal: input.signal ? AbortSignal.any([input.signal, timeout]) : timeout,
    })
    if (response.status === 404) {
      await response.body?.cancel()
      return undefined
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new AdapterError(
        502,
        'upstream_error',
        `OpenCode usage limits responded with ${response.status}`
      )
    }
    return response.json()
  }

  async probe(timeoutMs = 2_000, _options?: { start?: boolean }): Promise<OpenCodeProbe> {
    const started = Date.now()
    try {
      const info = await this.client.server.info({ signal: AbortSignal.timeout(timeoutMs) })
      return {
        ok: true,
        latencyMs: Date.now() - started,
        code: 'ok',
        ...(info.version ? { version: info.version } : {}),
      }
    } catch (cause) {
      const latencyMs = Date.now() - started
      const status = errorStatus(cause)
      if (status === 401 || status === 403) {
        return {
          ok: false,
          status,
          latencyMs,
          code: 'auth',
          message: `OpenCode rejected the password (${status})`,
        }
      }
      if (isTimeout(cause)) {
        return {
          ok: false,
          latencyMs,
          code: 'timeout',
          message: `OpenCode did not answer within ${timeoutMs}ms`,
        }
      }
      if (status !== undefined) {
        return {
          ok: false,
          status,
          latencyMs,
          code: 'http',
          message: `OpenCode responded with ${status}`,
        }
      }
      return {
        ok: false,
        latencyMs,
        code: 'unreachable',
        message: errorMessage(cause),
      }
    }
  }
}

/**
 * Translate SDK and declared OpenCode errors into the adapter's wire shape.
 * The SDK keeps the HTTP status only for undeclared responses, so declared
 * errors are mapped from their `_tag`.
 */
export function toAdapterError(cause: unknown): AdapterError {
  if (isAbort(cause)) throw cause
  if (cause instanceof AdapterError) return cause

  const status = errorStatus(cause)
  const tag = errorTag(cause)
  const message = errorMessage(cause)
  const details = errorDetails(cause)

  if (status === 401 || status === 403 || tag === 'UnauthorizedError' || tag === 'ForbiddenError') {
    return new AdapterError(
      502,
      'harness_auth',
      message || 'OpenCode rejected the adapter credentials',
      details
    )
  }

  if (status !== undefined) {
    return new AdapterError(
      status >= 500 ? 502 : status,
      tag ?? 'upstream_error',
      message || `OpenCode responded with ${status}`,
      details
    )
  }

  return new AdapterError(502, tag ?? 'upstream_error', message, details)
}

function errorStatus(cause: unknown): number | undefined {
  if (!isRecord(cause)) return undefined
  if (typeof cause.status === 'number') return cause.status

  if (isRecord(cause.cause) && typeof cause.cause.status === 'number') return cause.cause.status
  if (typeof cause.reason === 'string' && cause.reason === 'UnexpectedStatus') {
    if (isRecord(cause.cause) && typeof cause.cause.status === 'number') return cause.cause.status
  }

  const tag = typeof cause._tag === 'string' ? cause._tag : undefined
  if (tag === 'UnauthorizedError') return 401
  if (tag === 'ForbiddenError') return 403
  if (NOT_FOUND_TAGS.has(tag ?? '')) return 404
  if (CONFLICT_TAGS.has(tag ?? '')) return 409
  if (BAD_REQUEST_TAGS.has(tag ?? '')) return 400
  if (tag === 'InstructionEntryValueTooLargeError') return 413
  if (tag === 'ServiceUnavailableError') return 503
  if (tag === 'VcsInitNotSupportedError') return 501
  if (SERVER_TAGS.has(tag ?? '')) return 500
  return undefined
}

function errorTag(cause: unknown): string | undefined {
  if (isRecord(cause)) {
    if (typeof cause._tag === 'string') return cause._tag
    if (typeof cause.name === 'string' && cause.name !== 'Error' && cause.name !== 'ClientError') {
      return cause.name
    }
  }
  return undefined
}

function errorMessage(cause: unknown): string {
  if (isRecord(cause)) {
    if (typeof cause.message === 'string' && cause.message) return cause.message
    if (isRecord(cause.data) && typeof cause.data.message === 'string' && cause.data.message) {
      return cause.data.message
    }
    if (typeof cause.detail === 'string' && cause.detail) return cause.detail
  }
  return cause instanceof Error ? cause.message : String(cause)
}

function errorDetails(cause: unknown): { directory: string } | undefined {
  if (!isRecord(cause)) return undefined
  const directory =
    directoryFrom(cause.location) ??
    directoryFrom(cause.details) ??
    (isRecord(cause.data)
      ? (directoryFrom(cause.data.location) ?? directoryFrom(cause.data.details))
      : undefined)
  return directory === undefined ? undefined : { directory }
}

function directoryFrom(value: unknown): string | undefined {
  if (!isRecord(value) || typeof value.directory !== 'string' || !value.directory) return undefined
  return value.directory
}

function isTimeout(cause: unknown): boolean {
  return hasCauseName(cause, 'TimeoutError')
}

function isAbort(cause: unknown): boolean {
  return hasCauseName(cause, 'AbortError')
}

function hasCauseName(cause: unknown, name: string): boolean {
  let current: unknown = cause
  for (let depth = 0; depth < 8 && current !== undefined; depth += 1) {
    if (current instanceof Error && current.name === name) return true
    if (!isRecord(current)) return false
    current = current.cause
  }
  return false
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
