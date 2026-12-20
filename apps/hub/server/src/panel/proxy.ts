import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import type { Server } from 'node:http'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { CLARA_PANEL_SESSION_HEADER } from '@clara/api-contract'
import { PROTOCOL_VERSION } from '@clara/shared-types'
import {
  clearPanelRegistration,
  livePanelBackendHandoff,
  PANEL_BACKEND_TOKEN_HEADER,
  panelBackendFile,
  panelRegistrationFile,
  writePanelRegistration,
  type PanelBackendHandoff,
  type PanelRegistration,
} from '@clara/runtime-state'
import { SERVER_VERSION } from '../version.ts'
import { checkPanelRequest, PANEL_SECURITY_HEADERS } from './security.ts'

const HEALTH_PATH = '/health'
const ASSETS_PREFIX = '/assets/'
const MAX_HEADER_SIZE = 64 * 1024
const LOGIN_COOKIE = 'clara_panel_login'
const PANEL_HEADER = 'x-clara-panel'
const TRUSTED_HEADER = 'x-clara-panel-internal'
const MAX_AUTH_BODY_BYTES = 64 * 1024

const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

export type PanelProxyServerOptions = {
  port: number
  host?: string
  allowRemote?: boolean
  assetsDir?: string
  /** Mark the panel session cookie Secure behind an HTTPS proxy. */
  secureCookie?: boolean
  /** Handoff written by the hub core backend; defaults to the data dir file. */
  backendHandoffFile?: string
  /** Registration consumed by the hub core `/v1/hub-panel` bridge. */
  registrationFile?: string
  version?: string
  log?: (message: string, detail?: unknown) => void
}

export type PanelProxyServer = {
  url: string
  port: number
  host: string
  registration: PanelRegistration
  close: () => Promise<void>
}

type ProxyContext = {
  host: string
  port: number
  allowRemote: boolean
  assetsRoot: string | undefined
  indexHtml: Buffer | undefined
  secureCookie: boolean
  backendHandoffFile: string
  version: string
  log?: (message: string, detail?: unknown) => void
}

/**
 * The public panel process. It owns panel assets, the external Host/Origin
 * guards, response cookies, and streaming, and forwards panel API requests to
 * the hub core's private token-authenticated listener.
 */
export async function startPanelProxyServer(
  options: PanelProxyServerOptions
): Promise<PanelProxyServer> {
  const host = options.host ?? '127.0.0.1'
  const allowRemote = options.allowRemote === true
  const version = options.version ?? SERVER_VERSION
  const backendHandoffFile = options.backendHandoffFile ?? panelBackendFile(process.env)
  const registrationFile = options.registrationFile ?? panelRegistrationFile(process.env)
  const assetsRoot = resolveAssetsRoot(options.assetsDir)
  const indexHtml = readIndexHtml(assetsRoot)
  const secureCookie = options.secureCookie ?? readBooleanEnv('CLARA_PANEL_SECURE_COOKIE')
  let port = options.port

  const server = createServer({ maxHeaderSize: MAX_HEADER_SIZE }, (request, response) => {
    void handleRequest(request, response, {
      host,
      port,
      allowRemote,
      assetsRoot,
      indexHtml,
      secureCookie,
      backendHandoffFile,
      version,
      log: options.log,
    }).catch((cause) => {
      options.log?.('panel request failed', cause)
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
      options.log?.(`panel port ${options.port} is busy; choosing an ephemeral port`)
      await listen(server, host, 0)
    } else {
      await closeServer(server)
      throw cause
    }
  }
  const address = server.address()
  if (!address || typeof address === 'string') {
    await closeServer(server)
    throw new Error('The panel server did not report a TCP address')
  }
  port = address.port

  const advertisedHost = advertisedHostFor(host)
  const url = `http://${formatHost(advertisedHost)}:${port}/`
  const registration: PanelRegistration = {
    schema: 1,
    pid: process.pid,
    host: advertisedHost,
    port,
    url,
    startedAt: new Date().toISOString(),
    version,
  }
  try {
    writePanelRegistration(registration, registrationFile)
  } catch (cause) {
    await closeServer(server)
    throw cause
  }
  const onExit = (): void => clearPanelRegistration(process.pid, registrationFile)
  process.once('exit', onExit)
  let closed = false
  return {
    url,
    port,
    host,
    registration,
    close: async () => {
      if (closed) return
      closed = true
      process.off('exit', onExit)
      clearPanelRegistration(process.pid, registrationFile)
      await closeServer(server)
    },
  }
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  context: ProxyContext
): Promise<void> {
  for (const [name, value] of Object.entries(PANEL_SECURITY_HEADERS)) {
    response.setHeader(name, value)
  }

  const check = checkPanelRequest(request, context.port, { allowRemote: context.allowRemote })
  if (!check.ok) {
    sendJson(response, request.method, check.status, {
      error: { code: 'forbidden', message: check.message },
    })
    return
  }

  const method = request.method ?? 'GET'

  let url: URL
  try {
    url = new URL(request.url ?? '/', 'http://localhost')
  } catch {
    sendJson(response, method, 400, {
      error: { code: 'bad_request', message: 'Invalid request path' },
    })
    return
  }
  const pathname = url.pathname

  if (pathname === HEALTH_PATH && (method === 'GET' || method === 'HEAD')) {
    sendJson(response, method, 200, {
      ok: true,
      service: 'clara-panel',
      pid: process.pid,
      version: context.version,
      protocol: PROTOCOL_VERSION,
      mode: isContainerized() ? 'container' : 'local',
      host: context.host,
      bindHost: context.host,
    })
    return
  }

  if (isPanelProxyPath(pathname)) {
    const backend = livePanelBackendHandoff(context.backendHandoffFile)
    if (!backend) {
      sendPanelUnavailable(response, method, 'The hub panel backend is not ready')
      return
    }
    await proxyToBackend(request, response, context, url, backend)
    return
  }

  if (isV1Path(pathname)) {
    await handleApiBff(request, response, context, url)
    return
  }

  if (method !== 'GET' && method !== 'HEAD') {
    response.setHeader('allow', 'GET, HEAD')
    sendJson(response, method, 405, {
      error: { code: 'method_not_allowed', message: 'The hub panel is read-only' },
    })
    return
  }

  if (pathname === '/' || pathname === '/index.html') {
    if (!context.indexHtml) {
      sendText(
        response,
        method,
        503,
        'text/plain; charset=utf-8',
        'The Clara hub panel is not built. Run `pnpm build` in the repository, then restart the panel service.\n'
      )
      return
    }
    sendBuffer(response, method, 200, 'text/html; charset=utf-8', context.indexHtml, 'no-store')
    return
  }

  const assetPath =
    pathname === '/favicon.svg'
      ? pathname
      : pathname.startsWith(ASSETS_PREFIX)
        ? pathname
        : undefined
  if (!assetPath) {
    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'Not found' },
    })
    return
  }

  const file = resolveAsset(context.assetsRoot, assetPath)
  const contentType = file ? CONTENT_TYPES[extname(file)] : undefined
  if (!file || !contentType) {
    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'Not found' },
    })
    return
  }

  try {
    const body = readFileSync(file)
    const cache = pathname.startsWith(ASSETS_PREFIX)
      ? 'public, max-age=31536000, immutable'
      : 'no-store'
    sendBuffer(response, method, 200, contentType, body, cache)
  } catch (cause) {
    context.log?.('could not read a panel asset', cause)
    sendJson(response, method, 500, {
      error: { code: 'asset_failed', message: 'Could not read the panel asset' },
    })
  }
}

function isPanelProxyPath(pathname: string): boolean {
  return pathname === '/panel' || pathname.startsWith('/panel/')
}

function isV1Path(pathname: string): boolean {
  return pathname === '/v1' || pathname.startsWith('/v1/')
}

function validV1Path(pathname: string): boolean {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return false
  }
  if (decoded.includes('\\') || decoded.includes('\0')) return false
  if (decoded.split('/').some((segment) => segment === '.' || segment === '..')) return false
  return decoded === '/v1' || decoded.startsWith('/v1/')
}

function readLoginCookie(header: string | undefined): string | undefined {
  if (!header) return undefined
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    const name = part.slice(0, index).trim()
    if (name !== LOGIN_COOKIE) continue
    try {
      return decodeURIComponent(part.slice(index + 1).trim()) || undefined
    } catch {
      return undefined
    }
  }
  return undefined
}

function serializeLoginCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  const parts = [
    `${LOGIN_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ]
  if (maxAgeSeconds <= 0) parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT')
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

function requirePanelMutation(
  request: IncomingMessage,
  response: ServerResponse,
  method: string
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
  const contentType = request.headers['content-type']
  const hasBody =
    request.headers['transfer-encoding'] !== undefined ||
    (() => {
      const length = request.headers['content-length']?.trim()
      return length !== undefined && length !== '' && length !== '0'
    })()
  if ((contentType !== undefined && !isJsonContentType(contentType)) || (hasBody && !contentType)) {
    sendJson(response, method, 415, {
      error: { code: 'unsupported_media_type', message: 'Use content-type: application/json' },
    })
    return false
  }
  return true
}

function isJsonContentType(value: string | string[] | undefined): boolean {
  if (typeof value !== 'string') return false
  return value.split(';')[0]?.trim().toLowerCase() === 'application/json'
}

type BackendResponse = {
  status: number
  headers: IncomingHttpHeaders
  body: Buffer
}

function requestBackend(
  backend: PanelBackendHandoff,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: Buffer
): Promise<BackendResponse> {
  return new Promise((resolvePromise, reject) => {
    const outbound: Record<string, string> = {
      ...headers,
      [PANEL_BACKEND_TOKEN_HEADER]: backend.token,
    }
    if (body) outbound['content-length'] = String(body.byteLength)
    const upstream = httpRequest(
      {
        host: backend.host,
        port: backend.port,
        method,
        path,
        headers: outbound,
      },
      (upstreamResponse) => {
        const chunks: Buffer[] = []
        upstreamResponse.on('data', (chunk: Buffer) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        })
        upstreamResponse.once('end', () => {
          resolvePromise({
            status: upstreamResponse.statusCode ?? 502,
            headers: upstreamResponse.headers,
            body: Buffer.concat(chunks),
          })
        })
        upstreamResponse.once('error', reject)
      }
    )
    upstream.once('error', reject)
    upstream.end(body)
  })
}

type AuthStatusBody = {
  authenticated?: unknown
  setupRequired?: unknown
}

async function fetchAuthStatus(
  backend: PanelBackendHandoff,
  session: string | undefined,
  log?: (message: string, detail?: unknown) => void
): Promise<AuthStatusBody | undefined> {
  const headers: Record<string, string> = { accept: 'application/json' }
  if (session) headers[CLARA_PANEL_SESSION_HEADER] = session
  try {
    const upstream = await requestBackend(backend, 'GET', '/v1/panel-auth/status', headers)
    if (upstream.status !== 200) return undefined
    const parsed = JSON.parse(upstream.body.toString('utf8')) as unknown
    return isRecord(parsed) ? parsed : undefined
  } catch (cause) {
    log?.('panel auth status check failed', cause)
    return undefined
  }
}

async function readRequestBody(
  request: IncomingMessage
): Promise<
  { ok: true; body: Buffer } | { ok: false; status: number; code: string; message: string }
> {
  const chunks: Buffer[] = []
  let total = 0
  let tooLarge = false
  for await (const chunk of request) {
    if (tooLarge) continue
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    total += buffer.byteLength
    if (total > MAX_AUTH_BODY_BYTES) {
      tooLarge = true
      chunks.length = 0
      continue
    }
    chunks.push(buffer)
  }
  if (tooLarge) {
    return {
      ok: false,
      status: 413,
      code: 'body_too_large',
      message: `The request body may be at most ${MAX_AUTH_BODY_BYTES} bytes`,
    }
  }
  return { ok: true, body: Buffer.concat(chunks) }
}

function forwardedAuthHeaders(headers: IncomingHttpHeaders): Record<string, string> | undefined {
  const forwarded: Record<string, string> = {}
  for (const name of ['retry-after', 'allow'] as const) {
    const value = headers[name]
    if (typeof value === 'string') forwarded[name] = value
  }
  return Object.keys(forwarded).length > 0 ? forwarded : undefined
}

function finishAuthResponse(
  request: IncomingMessage,
  response: ServerResponse,
  upstream: BackendResponse,
  options: { cookie?: string } = {}
): void {
  const method = request.method
  const headers = forwardedAuthHeaders(upstream.headers)
  if (options.cookie) {
    response.setHeader('set-cookie', options.cookie)
  }
  if (method === 'HEAD') {
    sendJson(response, method, upstream.status, {}, headers)
    return
  }
  const contentType = upstream.headers['content-type']
  let parsed: unknown
  let json = false
  if (upstream.body.byteLength > 0) {
    try {
      parsed = JSON.parse(upstream.body.toString('utf8')) as unknown
      json = true
    } catch {
      // Non-JSON responses are forwarded verbatim.
    }
  } else {
    json = true
    parsed = undefined
  }
  if (json) {
    if (isRecord(parsed)) {
      delete parsed.token
      delete parsed.maxAgeSeconds
    }
    sendJson(response, method, upstream.status, parsed ?? {}, headers)
    return
  }
  response.statusCode = upstream.status
  response.setHeader(
    'content-type',
    typeof contentType === 'string' ? contentType : 'application/octet-stream'
  )
  response.setHeader('cache-control', 'no-store')
  response.setHeader('content-length', upstream.body.byteLength)
  for (const [name, value] of Object.entries(headers ?? {})) response.setHeader(name, value)
  response.end(upstream.body)
}

function forwardV1Headers(
  request: IncomingMessage,
  backend: PanelBackendHandoff,
  session: string | undefined
): Record<string, string | string[]> {
  const headers: Record<string, string | string[]> = {}
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined) continue
    if (
      HOP_BY_HOP_HEADERS.has(name) ||
      name === 'host' ||
      name === 'cookie' ||
      name === 'authorization' ||
      name === PANEL_BACKEND_TOKEN_HEADER ||
      name === CLARA_PANEL_SESSION_HEADER ||
      name === 'x-clara-agent' ||
      name === TRUSTED_HEADER
    ) {
      continue
    }
    headers[name] = value
  }
  if (session) headers[CLARA_PANEL_SESSION_HEADER] = session
  headers[PANEL_BACKEND_TOKEN_HEADER] = backend.token
  return headers
}

async function handleApiBff(
  request: IncomingMessage,
  response: ServerResponse,
  context: ProxyContext,
  url: URL
): Promise<void> {
  const method = request.method ?? 'GET'
  if (!validV1Path(url.pathname)) {
    sendJson(response, method, 400, {
      error: { code: 'invalid_path', message: 'The panel API only serves /v1 paths' },
    })
    return
  }
  if (method !== 'GET' && method !== 'HEAD' && !requirePanelMutation(request, response, method)) {
    return
  }

  const backend = livePanelBackendHandoff(context.backendHandoffFile)
  if (!backend) {
    sendPanelUnavailable(response, method, 'The hub panel backend is not ready')
    return
  }

  const pathname = url.pathname
  if (pathname === '/v1/panel-auth/status' && (method === 'GET' || method === 'HEAD')) {
    const session = readLoginCookie(request.headers.cookie)
    await proxyToBackend(request, response, context, url, backend, {
      path: `${url.pathname}${url.search}`,
      headers: forwardV1Headers(request, backend, session),
      omitSetCookie: true,
    })
    return
  }

  if (
    (pathname === '/v1/panel-auth/login' || pathname === '/v1/panel-auth/setup') &&
    method === 'POST'
  ) {
    await forwardCredentialLogin(request, response, context, backend, url)
    return
  }

  if (pathname === '/v1/panel-auth/password' && method === 'POST') {
    const session = await requireVerifiedCookie(request, response, context, backend)
    if (!session) return
    await forwardPasswordChange(request, response, context, backend, url, session)
    return
  }

  if (pathname === '/v1/panel-auth/login' && method === 'DELETE') {
    const session = await requireVerifiedCookie(request, response, context, backend)
    if (!session) return
    await forwardLogout(request, response, context, backend, url, session)
    return
  }

  await forwardAuthorizedV1(request, response, context, backend, url)
}

async function requireVerifiedCookie(
  request: IncomingMessage,
  response: ServerResponse,
  context: ProxyContext,
  backend: PanelBackendHandoff
): Promise<string | undefined> {
  const method = request.method ?? 'GET'
  const session = readLoginCookie(request.headers.cookie)
  if (!session) {
    sendJson(response, method, 401, {
      error: { code: 'unauthorized', message: 'Sign in to the hub panel' },
    })
    return undefined
  }
  const status = await fetchAuthStatus(backend, session, context.log)
  if (!status) {
    sendPanelUnavailable(response, method, 'The hub panel backend is not reachable')
    return undefined
  }
  if (status.authenticated !== true) {
    sendJson(response, method, 401, {
      error: { code: 'unauthorized', message: 'Sign in to the hub panel' },
    })
    return undefined
  }
  return session
}

async function forwardCredentialLogin(
  request: IncomingMessage,
  response: ServerResponse,
  context: ProxyContext,
  backend: PanelBackendHandoff,
  url: URL
): Promise<void> {
  const method = request.method ?? 'POST'
  const payload = await readRequestBody(request)
  if (!payload.ok) {
    sendJson(response, method, payload.status, {
      error: { code: payload.code, message: payload.message },
    })
    return
  }
  let upstream: BackendResponse
  try {
    upstream = await requestBackend(
      backend,
      method,
      `${url.pathname}${url.search}`,
      {
        'content-type': request.headers['content-type'] ?? 'application/json',
        accept: request.headers.accept ?? 'application/json',
      },
      payload.body
    )
  } catch (cause) {
    context.log?.('panel auth request failed', cause)
    sendPanelUnavailable(response, method, 'The hub panel backend is not reachable')
    return
  }
  const cookie = loginCookieFromResponse(upstream, context.secureCookie)
  finishAuthResponse(request, response, upstream, cookie ? { cookie } : {})
}

function loginCookieFromResponse(upstream: BackendResponse, secure: boolean): string | undefined {
  if (upstream.status < 200 || upstream.status >= 300) return undefined
  try {
    const parsed = JSON.parse(upstream.body.toString('utf8')) as unknown
    if (!isRecord(parsed)) return undefined
    const { token, maxAgeSeconds } = parsed
    if (typeof token !== 'string' || token.length === 0 || typeof maxAgeSeconds !== 'number') {
      return undefined
    }
    return serializeLoginCookie(token, maxAgeSeconds, secure)
  } catch {
    return undefined
  }
}

async function forwardPasswordChange(
  request: IncomingMessage,
  response: ServerResponse,
  context: ProxyContext,
  backend: PanelBackendHandoff,
  url: URL,
  session: string
): Promise<void> {
  const method = request.method ?? 'POST'
  const payload = await readRequestBody(request)
  if (!payload.ok) {
    sendJson(response, method, payload.status, {
      error: { code: payload.code, message: payload.message },
    })
    return
  }
  let upstream: BackendResponse
  try {
    upstream = await requestBackend(
      backend,
      method,
      `${url.pathname}${url.search}`,
      {
        'content-type': request.headers['content-type'] ?? 'application/json',
        accept: request.headers.accept ?? 'application/json',
        [CLARA_PANEL_SESSION_HEADER]: session,
      },
      payload.body
    )
  } catch (cause) {
    context.log?.('panel password change failed', cause)
    sendPanelUnavailable(response, method, 'The hub panel backend is not reachable')
    return
  }
  const cookie = loginCookieFromResponse(upstream, context.secureCookie)
  finishAuthResponse(request, response, upstream, cookie ? { cookie } : {})
}

async function forwardLogout(
  request: IncomingMessage,
  response: ServerResponse,
  context: ProxyContext,
  backend: PanelBackendHandoff,
  url: URL,
  session: string
): Promise<void> {
  const method = request.method ?? 'DELETE'
  let upstream: BackendResponse
  try {
    upstream = await requestBackend(backend, method, `${url.pathname}${url.search}`, {
      accept: request.headers.accept ?? 'application/json',
      [CLARA_PANEL_SESSION_HEADER]: session,
    })
  } catch (cause) {
    context.log?.('panel logout failed', cause)
    sendPanelUnavailable(response, method, 'The hub panel backend is not reachable')
    return
  }
  const cookie =
    upstream.status >= 200 && upstream.status < 300
      ? serializeLoginCookie('', 0, context.secureCookie)
      : undefined
  finishAuthResponse(request, response, upstream, cookie ? { cookie } : {})
}

async function forwardAuthorizedV1(
  request: IncomingMessage,
  response: ServerResponse,
  context: ProxyContext,
  backend: PanelBackendHandoff,
  url: URL
): Promise<void> {
  const method = request.method ?? 'GET'
  const session = readLoginCookie(request.headers.cookie)
  const status = await fetchAuthStatus(backend, session, context.log)
  if (!status) {
    sendPanelUnavailable(response, method, 'The hub panel backend is not reachable')
    return
  }
  if (status.setupRequired === true) {
    sendJson(response, method, 503, {
      error: {
        code: 'setup_required',
        message: 'Create the hub owner account before using the hub API',
      },
    })
    return
  }
  if (status.authenticated !== true) {
    sendJson(response, method, 401, {
      error: { code: 'unauthorized', message: 'Sign in to the hub panel' },
    })
    return
  }
  await proxyToBackend(request, response, context, url, backend, {
    path: `${url.pathname}${url.search}`,
    headers: forwardV1Headers(request, backend, session),
    omitSetCookie: true,
  })
}

type ProxyOptions = {
  headers?: Record<string, string | string[]>
  path?: string
  omitSetCookie?: boolean
}

function proxyToBackend(
  request: IncomingMessage,
  response: ServerResponse,
  context: ProxyContext,
  url: URL,
  backend: PanelBackendHandoff,
  options: ProxyOptions = {}
): Promise<void> {
  return new Promise((resolvePromise) => {
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      resolvePromise()
    }
    const upstream = httpRequest({
      host: backend.host,
      port: backend.port,
      method: request.method,
      path: options.path ?? `${url.pathname}${url.search}`,
      headers: options.headers ?? forwardRequestHeaders(request, backend),
    })

    upstream.once('response', (upstreamResponse) => {
      if (response.headersSent) {
        upstreamResponse.destroy()
        finish()
        return
      }
      response.statusCode = upstreamResponse.statusCode ?? 502
      if (upstreamResponse.statusMessage) {
        response.statusMessage = upstreamResponse.statusMessage
      }
      for (const [name, value] of Object.entries(upstreamResponse.headers)) {
        if (value === undefined || HOP_BY_HOP_HEADERS.has(name)) continue
        if (options.omitSetCookie && name === 'set-cookie') continue
        response.setHeader(name, value)
      }
      response.flushHeaders()
      response.socket?.setNoDelay(true)

      const done = (): void => {
        if (!response.writableEnded) response.end()
        finish()
      }
      upstreamResponse.once('end', done)
      upstreamResponse.once('close', done)
      upstreamResponse.once('error', (cause) => {
        context.log?.('panel backend response failed', cause)
        response.destroy()
        finish()
      })
      if (request.method === 'HEAD') {
        upstreamResponse.resume()
        done()
        return
      }
      upstreamResponse.pipe(response)
    })

    upstream.once('error', (cause) => {
      context.log?.('panel backend request failed', cause)
      if (!response.headersSent && !response.destroyed) {
        sendPanelUnavailable(response, request.method, 'The hub panel backend is not reachable')
      } else if (!response.destroyed) {
        response.destroy()
      }
      finish()
    })

    response.once('close', () => {
      if (!response.writableEnded) upstream.destroy()
      finish()
    })
    request.once('error', (cause) => {
      context.log?.('panel client request failed', cause)
      upstream.destroy()
      if (!response.headersSent && !response.destroyed) {
        sendJson(response, request.method, 400, {
          error: { code: 'bad_request', message: 'The panel request could not be read' },
        })
      }
      finish()
    })
    request.pipe(upstream)
  })
}

function forwardRequestHeaders(
  request: IncomingMessage,
  backend: PanelBackendHandoff
): Record<string, string | string[]> {
  const headers: Record<string, string | string[]> = {}
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined) continue
    if (HOP_BY_HOP_HEADERS.has(name) || name === 'host' || name === PANEL_BACKEND_TOKEN_HEADER) {
      continue
    }
    headers[name] = value
  }
  headers[PANEL_BACKEND_TOKEN_HEADER] = backend.token
  return headers
}

function sendPanelUnavailable(
  response: ServerResponse,
  method: string | undefined,
  message: string
): void {
  sendJson(response, method, 503, {
    error: { code: 'panel_unavailable', message },
  })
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

function sendText(
  response: ServerResponse,
  method: string | undefined,
  status: number,
  contentType: string,
  text: string
): void {
  sendBuffer(response, method, status, contentType, Buffer.from(text), 'no-store')
}

function sendBuffer(
  response: ServerResponse,
  method: string | undefined,
  status: number,
  contentType: string,
  body: Buffer,
  cacheControl: string
): void {
  response.statusCode = status
  response.setHeader('content-type', contentType)
  response.setHeader('cache-control', cacheControl)
  response.setHeader('content-length', body.byteLength)
  response.end(method === 'HEAD' ? undefined : body)
}

function resolveAssetsRoot(assetsDir: string | undefined): string | undefined {
  if (!assetsDir) return undefined
  try {
    return realpathSync(assetsDir)
  } catch {
    return undefined
  }
}

function readIndexHtml(assetsRoot: string | undefined): Buffer | undefined {
  if (!assetsRoot) return undefined
  try {
    return readFileSync(join(assetsRoot, 'index.html'))
  } catch {
    return undefined
  }
}

function resolveAsset(assetsRoot: string | undefined, requestPath: string): string | undefined {
  if (!assetsRoot) return undefined

  let decoded: string
  try {
    decoded = decodeURIComponent(requestPath)
  } catch {
    return undefined
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return undefined
  if (decoded.split('/').some((segment) => segment === '..' || segment === '.')) return undefined

  try {
    const target = realpathSync(resolve(assetsRoot, `.${decoded}`))
    if (target !== assetsRoot && !target.startsWith(`${assetsRoot}${sep}`)) return undefined
    return statSync(target).isFile() ? target : undefined
  } catch {
    return undefined
  }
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

function advertisedHostFor(host: string): string {
  return isUnspecifiedHost(host) ? '127.0.0.1' : host
}

function formatHost(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
}

function isUnspecifiedHost(host: string): boolean {
  return host === '0.0.0.0' || host === '::' || host === '[::]'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readBooleanEnv(name: string): boolean {
  const value = process.env[name]?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}

function isContainerized(): boolean {
  const value = process.env.CLARA_SERVER_CONTAINER?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}
