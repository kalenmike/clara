import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Server } from 'node:http'
import { getRequestListener } from '@hono/node-server'
import {
  clearPanelBackendHandoff,
  PANEL_BACKEND_TOKEN_HEADER,
  panelBackendFile,
  writePanelBackendHandoff,
} from '@clara/runtime-state'
import { PROTOCOL_VERSION } from '@clara/shared-types'
import { SERVER_VERSION } from '../version.ts'
import { TRUSTED_API_HEADER, type ApiApp } from '../api/context.ts'
import type { PanelAuth } from './auth.ts'
import { isLoopbackAddress, PANEL_SECURITY_HEADERS } from './security.ts'

const HEALTH_PATH = '/health'
const LOOPBACK_BIND_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const SETUP_ALLOWED_API_PATHS = new Set([
  '/v1/panel-auth/status',
  '/v1/panel-auth/login',
  '/v1/panel-auth/setup',
])

export type PanelBackendServerOptions = {
  auth: PanelAuth
  /** The hub Hono API app served on `/v1/*` after launch-token validation. */
  api?: ApiApp
  port: number
  /** The private panel channel is always loopback-only. */
  host?: string
  /** The 0600 handoff file carrying this launch's token and endpoint. */
  handoffFile?: string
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

/**
 * The private loopback listener behind the public panel process. It only
 * forwards the authenticated `/v1` gateway to the hub API and answers health;
 * the public process owns panel sessions, cookies, assets, and Host/Origin
 * checks.
 */
export async function startPanelBackendServer(
  options: PanelBackendServerOptions
): Promise<PanelBackendServer> {
  const host = options.host ?? '127.0.0.1'
  if (!LOOPBACK_BIND_HOSTS.has(host)) {
    throw new Error(`The hub panel backend only binds loopback, not ${host}`)
  }
  const token = randomBytes(32).toString('base64url')
  const handoffFile = options.handoffFile ?? panelBackendFile(process.env)
  const api = options.api
  const apiListener = api
    ? getRequestListener(async (request) => {
        // The host validated the launch token; replace any client-supplied
        // transport markers with our trusted internal marker.
        const headers = new Headers(request.headers)
        headers.delete('x-clara-agent')
        headers.delete(TRUSTED_API_HEADER)
        headers.delete(PANEL_BACKEND_TOKEN_HEADER)
        headers.set(TRUSTED_API_HEADER, '1')
        return api.fetch(new Request(request, { headers }))
      })
    : undefined

  // Cookies are host-scoped, so unrelated apps on 127.0.0.1 can share a jar
  // larger than Node's 16k default.
  const server = createServer({ maxHeaderSize: 64 * 1024 }, (request, response) => {
    void handleRequest(request, response, {
      auth: options.auth,
      apiListener,
      host,
      token,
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

type ApiListener = (request: IncomingMessage, response: ServerResponse) => Promise<void>

type RequestContext = {
  auth: PanelAuth
  apiListener?: ApiListener
  host: string
  token: string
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

  if (pathname === '/v1' || pathname.startsWith('/v1/')) {
    if (!backendTokenMatches(request, context.token)) {
      sendJson(response, method, 401, {
        error: {
          code: 'backend_unauthorized',
          message: 'The hub API backend requires its launch token',
        },
      })
      return
    }
    if (!context.auth.configured() && !SETUP_ALLOWED_API_PATHS.has(pathname)) {
      sendJson(response, method, 503, {
        error: {
          code: 'setup_required',
          message: 'Create the hub owner account before using the hub API',
        },
      })
      return
    }
    if (!context.apiListener) {
      sendJson(response, method, 503, {
        error: { code: 'api_unavailable', message: 'The hub API is not available' },
      })
      return
    }
    await context.apiListener(request, response)
    return
  }

  sendJson(response, method, 404, {
    error: { code: 'not_found', message: 'Not found' },
  })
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
