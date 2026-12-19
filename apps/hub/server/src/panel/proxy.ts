import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import type { Server } from 'node:http'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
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
  let port = options.port

  const server = createServer({ maxHeaderSize: MAX_HEADER_SIZE }, (request, response) => {
    void handleRequest(request, response, {
      host,
      port,
      allowRemote,
      assetsRoot,
      indexHtml,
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

function proxyToBackend(
  request: IncomingMessage,
  response: ServerResponse,
  context: ProxyContext,
  url: URL,
  backend: PanelBackendHandoff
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
      path: `${url.pathname}${url.search}`,
      headers: forwardRequestHeaders(request, backend),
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

function isContainerized(): boolean {
  const value = process.env.CLARA_SERVER_CONTAINER?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}
