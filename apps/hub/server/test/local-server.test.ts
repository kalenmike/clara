import { WebSocket } from 'ws'
import { afterEach, describe, expect, it } from 'vitest'
import type { Connection } from '../src/access/types.ts'
import type { Agent } from '../src/agent.ts'
import type { ApiApp } from '../src/api/context.ts'
import { LocalTransport } from '../src/local-server.ts'

const agents: LocalTransport[] = []

function transport(hosts: string[]): LocalTransport {
  const value = new LocalTransport({
    host: hosts[0] ?? '127.0.0.1',
    hosts,
    port: 0,
    agent: {
      handleMessage: () => undefined,
      disconnect: () => undefined,
      reset: () => undefined,
    } as unknown as Agent,
    api: {
      fetch: async () => new Response('ok'),
    } as unknown as ApiApp,
    sockets: new Set(),
    log: () => undefined,
  })
  agents.push(value)
  return value
}

afterEach(async () => {
  await Promise.all(agents.splice(0).map((value) => value.stop()))
})

async function waitFor<T>(read: () => T | undefined, timeout = 2_000): Promise<T> {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const value = read()
    if (value !== undefined) return value
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('Timed out waiting for the local transport')
}

describe('LocalTransport', () => {
  it('keeps the primary listener when an extra address cannot bind', async () => {
    const value = transport(['127.0.0.1', '203.0.113.1'])
    await value.start()

    expect(value.active).toBe(true)
    expect(value.hosts).toEqual(['127.0.0.1'])
    expect(value.port).toBeGreaterThan(0)
  })

  it('rebinds on the same port after the access mode changes', async () => {
    const value = transport(['127.0.0.1'])
    await value.start()
    const port = value.port
    await value.stop()

    value.setHosts(['127.0.0.1'])
    await value.start()

    expect(value.active).toBe(true)
    expect(value.hosts).toEqual(['127.0.0.1'])
    expect(value.port).toBe(port)
  })

  it('streams API response chunks and forwards a client abort to the API', async () => {
    let release: (() => void) | undefined
    let aborted = false
    const encoder = new TextEncoder()
    const value = new LocalTransport({
      host: '127.0.0.1',
      hosts: ['127.0.0.1'],
      port: 0,
      agent: {
        handleMessage: () => undefined,
        releaseConnection: () => undefined,
        disconnect: () => undefined,
        reset: () => undefined,
      } as unknown as Agent,
      api: {
        fetch: async (request: Request) => {
          request.signal.addEventListener('abort', () => {
            aborted = true
          })
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode('{"type":"started"}\n'))
              release = () => {
                try {
                  controller.enqueue(encoder.encode('{"type":"ended"}\n'))
                  controller.close()
                } catch {
                  // The client may already have aborted.
                }
              }
            },
          })
          return new Response(body, {
            status: 200,
            headers: { 'content-type': 'application/x-ndjson' },
          })
        },
      } as unknown as ApiApp,
      sockets: new Set(),
      log: () => undefined,
    })
    agents.push(value)
    await value.start()
    const controller = new AbortController()
    const response = await fetch(`http://127.0.0.1:${value.port}/v1/voice/speech`, {
      method: 'POST',
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: '{}',
      signal: controller.signal,
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/x-ndjson')
    const reader = response.body?.getReader()
    expect(reader).toBeDefined()
    const first = await reader!.read()
    expect(new TextDecoder().decode(first.value)).toContain('"type":"started"')

    controller.abort()
    await waitFor(() => (aborted ? true : undefined))
    release?.()
    await reader!.cancel().catch(() => undefined)
  })

  it('gives each socket its own connection and releases it on close', async () => {
    const received: Array<{ raw: string; connection: Connection }> = []
    const released: Connection[] = []
    const value = new LocalTransport({
      host: '127.0.0.1',
      hosts: ['127.0.0.1'],
      port: 0,
      agent: {
        handleMessage: (raw: string, connection: Connection) => received.push({ raw, connection }),
        releaseConnection: (connection: Connection) => released.push(connection),
        disconnect: () => undefined,
        reset: () => undefined,
      } as unknown as Agent,
      api: {
        fetch: async () => new Response('ok'),
      } as unknown as ApiApp,
      sockets: new Set(),
      log: () => undefined,
    })
    agents.push(value)
    await value.start()

    const socket = new WebSocket(`ws://127.0.0.1:${value.port}/ws`)
    await new Promise<void>((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('error', reject)
    })
    socket.send('hello')
    const message = await waitFor(() => received[0])
    expect(message.raw).toBe('hello')
    expect(message.connection).toMatchObject({ transport: 'local' })
    expect(message.connection.id).toBeTruthy()

    socket.close()
    await waitFor(() => (released.includes(message.connection) ? true : undefined))
  })
})
