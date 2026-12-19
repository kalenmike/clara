import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import {
  CLIENT_STATUS_TOKEN_HEADER,
  clearClientStatusHandoff,
  clientStatusFile,
  liveClientStatusHandoff,
  writeClientStatusHandoff,
} from '@clara/runtime-state'
import {
  CLIENT_STATUS_SCHEMA_VERSION,
  type ClientStatusConnection,
  type ClientStatusDevice,
  type ClientStatusPairing,
  type ClientStatusSnapshot,
  type PanelConnectionTransport,
} from '@clara/shared-types'
import type { AgentSessionInfo } from './agent.ts'
import { isLoopbackAddress, PANEL_SECURITY_HEADERS } from './panel/security.ts'
import type { DeviceInfo } from './store/devices.ts'

const CLIENT_STATUS_PATH = '/v1/clients'
const CLIENT_STATUS_HOST = '127.0.0.1'

export type ClientStatusSource = {
  localSessions: (now: number) => readonly AgentSessionInfo[]
  relaySessions: (now: number) => readonly AgentSessionInfo[]
  devices: () => readonly DeviceInfo[]
  trafficEnabled: () => boolean
  now?: () => number
}

export type ClientStatusBridgeOptions = {
  source: ClientStatusSource
  /** The 0600 handoff file carrying this launch's token and endpoint. */
  handoffFile?: string
  log?: (message: string, detail?: unknown) => void
}

export type ClientStatusBridge = {
  host: typeof CLIENT_STATUS_HOST
  port: number
  url: string
  token: string
  handoffFile: string
  close: () => Promise<void>
}

/** Build the read-only client view from the same live sessions the panel reads. */
export function buildClientStatusSnapshot(
  source: ClientStatusSource,
  now = source.now?.() ?? Date.now()
): ClientStatusSnapshot {
  const allDevices = source.devices()
  const activeDevices = new Map<string, DeviceInfo>()
  for (const device of allDevices) {
    if (device.revokedAt === undefined) activeDevices.set(device.id, device)
  }
  const trafficEnabled = source.trafficEnabled()
  const clients: ClientStatusConnection[] = []
  const pairing: ClientStatusPairing[] = []
  const connectedDeviceIds = new Set<string>()

  const collect = (
    sessions: readonly AgentSessionInfo[],
    transport: PanelConnectionTransport
  ): void => {
    for (const session of sessions) {
      if (session.kind === 'adapter') continue
      const connectedAt = new Date(session.connectedAt).toISOString()
      const lastSeenAt = new Date(session.lastSeen).toISOString()
      const idleMs = Math.max(0, now - session.lastSeen)
      if (session.kind === 'enroll') {
        pairing.push({
          sid: session.sid,
          ...(session.deviceClass ? { deviceClass: session.deviceClass } : {}),
          transport,
          connectedAt,
          lastSeenAt,
          idleMs,
          holdPhone: session.holdPhone,
        })
        continue
      }
      if (session.kind !== 'device') continue
      const deviceId = session.deviceId
      const device = deviceId ? activeDevices.get(deviceId) : undefined
      if (!deviceId || !device) continue
      connectedDeviceIds.add(deviceId)
      const deviceLabel = nonEmpty(device.label) ?? nonEmpty(session.deviceLabel) ?? deviceId
      const deviceAlias = nonEmpty(device.alias)
      clients.push({
        sid: session.sid,
        deviceId,
        deviceLabel,
        ...(deviceAlias ? { deviceAlias } : {}),
        ...(session.deviceClass ? { deviceClass: session.deviceClass } : {}),
        transport,
        connectedAt,
        lastSeenAt,
        idleMs,
        requests: session.requests,
        ...(trafficEnabled
          ? {
              requestsTotal: session.requestsTotal,
              bytesIn: session.bytesIn,
              bytesOut: session.bytesOut,
            }
          : {}),
        holdPhone: session.holdPhone,
      })
    }
  }

  collect(source.localSessions(now), 'local')
  collect(source.relaySessions(now), 'relay')
  clients.sort((left, right) => left.connectedAt.localeCompare(right.connectedAt))
  pairing.sort((left, right) => left.connectedAt.localeCompare(right.connectedAt))

  const latestConnectedSeen = new Map<string, number>()
  for (const client of clients) {
    const seen = Date.parse(client.lastSeenAt)
    const current = latestConnectedSeen.get(client.deviceId)
    if (current === undefined || seen > current) latestConnectedSeen.set(client.deviceId, seen)
  }
  const devices: ClientStatusDevice[] = allDevices.map((device) => {
    const online = connectedDeviceIds.has(device.id)
    const state = online ? 'online' : device.revokedAt !== undefined ? 'forgotten' : 'offline'
    const alias = nonEmpty(device.alias)
    const lastSeenAt =
      state === 'online'
        ? (latestConnectedSeen.get(device.id) ?? device.lastSeenAt)
        : device.lastSeenAt
    return {
      id: device.id,
      label: nonEmpty(device.label) ?? device.id,
      ...(alias ? { alias } : {}),
      ...(device.lastDeviceClass ? { deviceClass: device.lastDeviceClass } : {}),
      ...(device.lastTransport ? { lastTransport: device.lastTransport } : {}),
      ...(lastSeenAt !== undefined ? { lastSeenAt: new Date(lastSeenAt).toISOString() } : {}),
      state,
    }
  })
  devices.sort(
    (left, right) =>
      DEVICE_STATE_ORDER[left.state] - DEVICE_STATE_ORDER[right.state] ||
      (left.alias ?? left.label).localeCompare(right.alias ?? right.label) ||
      left.id.localeCompare(right.id)
  )

  return {
    schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
    generatedAt: new Date(now).toISOString(),
    activePairedDevices: activeDevices.size,
    connectedPairedDevices: Math.min(connectedDeviceIds.size, activeDevices.size),
    traffic: trafficEnabled ? 'available' : 'unavailable',
    clients,
    devices,
    pairing,
  }
}

const DEVICE_STATE_ORDER = { online: 0, offline: 1, forgotten: 2 } as const

export async function startClientStatusBridge(
  options: ClientStatusBridgeOptions
): Promise<ClientStatusBridge> {
  const host = CLIENT_STATUS_HOST
  const token = randomBytes(32).toString('base64url')
  const handoffFile = options.handoffFile ?? clientStatusFile(process.env)
  // Drop a handoff left by a previous launch (or a corrupt file) before binding.
  if (!liveClientStatusHandoff(handoffFile)) clearClientStatusHandoff(undefined, handoffFile)

  const server = createServer((request, response) => {
    void handleClientStatusRequest(request, response, {
      source: options.source,
      token,
      ...(options.log ? { log: options.log } : {}),
    }).catch((cause) => {
      options.log?.('client status request failed', cause)
      if (!response.headersSent && !response.destroyed) {
        sendJson(response, request.method, 500, {
          error: { code: 'internal', message: 'The hub could not complete the request' },
        })
      } else if (!response.destroyed) {
        response.end()
      }
    })
  })

  try {
    await listen(server, host, 0)
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('The client status bridge did not report a TCP address')
    }
    const port = address.port
    const url = `http://${host}:${port}/`
    writeClientStatusHandoff(
      {
        schema: 1,
        pid: process.pid,
        host,
        port,
        url,
        token,
        startedAt: new Date().toISOString(),
      },
      handoffFile
    )
    const onExit = (): void => clearClientStatusHandoff(process.pid, handoffFile)
    process.once('exit', onExit)
    let closed = false
    return {
      host,
      port,
      url,
      token,
      handoffFile,
      close: async () => {
        if (closed) return
        closed = true
        process.off('exit', onExit)
        clearClientStatusHandoff(process.pid, handoffFile)
        await closeServer(server)
      },
    }
  } catch (cause) {
    await closeServer(server)
    throw cause
  }
}

type ClientStatusRequestContext = {
  source: ClientStatusSource
  token: string
  log?: (message: string, detail?: unknown) => void
}

export async function handleClientStatusRequest(
  request: IncomingMessage,
  response: ServerResponse,
  context: ClientStatusRequestContext
): Promise<void> {
  for (const [name, value] of Object.entries(PANEL_SECURITY_HEADERS)) {
    response.setHeader(name, value)
  }

  const method = request.method ?? 'GET'
  if (!isLoopbackAddress(request.socket.remoteAddress)) {
    sendJson(response, method, 403, {
      error: {
        code: 'forbidden',
        message: 'The client status bridge is only available on loopback',
      },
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

  if (pathname !== CLIENT_STATUS_PATH) {
    sendJson(response, method, 404, {
      error: { code: 'not_found', message: 'Not found' },
    })
    return
  }

  if (method !== 'GET') {
    response.setHeader('allow', 'GET')
    sendJson(response, method, 405, {
      error: {
        code: 'method_not_allowed',
        message: 'The client status endpoint only accepts GET',
      },
    })
    return
  }

  if (!clientStatusTokenMatches(request, context.token)) {
    sendJson(response, method, 401, {
      error: {
        code: 'unauthorized',
        message: 'The client status bridge requires its launch token',
      },
    })
    return
  }

  try {
    sendJson(response, method, 200, buildClientStatusSnapshot(context.source))
  } catch (cause) {
    context.log?.('could not build the client status snapshot', cause)
    sendJson(response, method, 500, {
      error: { code: 'snapshot_failed', message: 'Could not read the hub client status' },
    })
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function clientStatusTokenMatches(request: IncomingMessage, expected: string): boolean {
  const supplied = request.headers[CLIENT_STATUS_TOKEN_HEADER]
  if (typeof supplied !== 'string' || !supplied) return false
  const actual = Buffer.from(supplied)
  const wanted = Buffer.from(expected)
  return actual.length === wanted.length && timingSafeEqual(actual, wanted)
}

function sendJson(
  response: ServerResponse,
  method: string | undefined,
  status: number,
  body: unknown
): void {
  const text = JSON.stringify(body)
  response.statusCode = status
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.setHeader('cache-control', 'no-store')
  response.setHeader('content-length', Buffer.byteLength(text))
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
