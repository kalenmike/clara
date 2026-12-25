import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket, WebSocketServer } from 'ws'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { VoiceService } from '../src/voice/service.ts'

const servers: Server[] = []
const wssList: WebSocketServer[] = []
const sockets: WebSocket[] = []

afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    try {
      socket.terminate()
    } catch {
      // Already closed.
    }
  }
  for (const wss of wssList.splice(0)) {
    await new Promise<void>((resolve) => wss.close(() => resolve()))
  }
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

type FakeFrame = Record<string, unknown>

type FakeConnection = {
  socket: WebSocket
  frames: FakeFrame[]
  closed: boolean
  closedPromise: Promise<void>
  sendJson(value: unknown): void
  sendBinaryFrame(header: Record<string, unknown>, payload?: Buffer): void
}

type FakeBlabOptions = {
  token?: string
  capabilityStatus?: number
  capabilities?: unknown
  capabilitiesRaw?: string
  speechStatus?: number
  onSpeech?: (connection: FakeConnection, frame: FakeFrame) => void
}

function capabilityBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'blab',
    version: '0.1.0',
    apiVersion: 1,
    voices: [
      { id: 'af_heart', name: 'Heart', language: 'en-US', gender: 'female' },
      { id: 'bf_emma', name: 'Emma', language: 'en-GB', gender: 'female' },
    ],
    defaultVoice: 'af_heart',
    speed: { min: 0.5, max: 2.0, default: 1.0 },
    sampleRate: 24000,
    outputs: ['device', 'stream'],
    audioFormat: { encoding: 'f32le', sampleRate: 24000, channels: 1 },
    ...overrides,
  }
}

async function startFakeBlab(options: FakeBlabOptions = {}) {
  const token = options.token ?? 'blab-token'
  const connections: FakeConnection[] = []
  const seenPaths: string[] = []
  const wss = new WebSocketServer({ noServer: true })
  wssList.push(wss)
  const server = createServer((request: IncomingMessage, response) => {
    const path = request.url ?? '/'
    seenPaths.push(path)
    if (path === '/health') {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ status: 'ok', name: 'blab', version: '0.1.0' }))
      return
    }
    if (path === '/v1/capabilities') {
      if (request.headers.authorization !== `Bearer ${token}`) {
        response.statusCode = 401
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({ detail: 'unauthorized' }))
        return
      }
      if (options.capabilityStatus && options.capabilityStatus !== 200) {
        response.statusCode = options.capabilityStatus
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({ detail: 'not ready' }))
        return
      }
      response.statusCode = 200
      response.setHeader('content-type', 'application/json')
      response.end(
        options.capabilitiesRaw ?? JSON.stringify(options.capabilities ?? capabilityBody())
      )
      return
    }
    response.statusCode = 404
    response.end()
  })
  server.on('upgrade', (request, socket, head) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    if (path !== '/v1/speech') {
      socket.destroy()
      return
    }
    if (options.speechStatus && options.speechStatus !== 101) {
      socket.write(
        `HTTP/1.1 ${options.speechStatus} ${options.speechStatus === 401 ? 'Unauthorized' : 'Error'}\r\nConnection: close\r\n\r\n`
      )
      socket.destroy()
      return
    }
    if (request.headers.authorization !== `Bearer ${token}`) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      sockets.push(ws)
      let resolveClosed: () => void = () => undefined
      const closedPromise = new Promise<void>((resolve) => {
        resolveClosed = resolve
      })
      const connection: FakeConnection = {
        socket: ws,
        frames: [],
        closed: false,
        closedPromise,
        sendJson(value) {
          ws.send(JSON.stringify(value))
        },
        sendBinaryFrame(header, payload = Buffer.alloc(0)) {
          ws.send(audioFrame(header, payload))
        },
      }
      connections.push(connection)
      ws.on('close', () => {
        connection.closed = true
        resolveClosed()
      })
      ws.on('message', (data, isBinary) => {
        if (isBinary) return
        const frame = JSON.parse(data.toString()) as FakeFrame
        connection.frames.push(frame)
        options.onSpeech?.(connection, frame)
      })
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  servers.push(server)
  const port = (server.address() as AddressInfo).port
  return {
    url: `http://127.0.0.1:${port}`,
    token,
    connections,
    seenPaths,
    close: async () => {
      for (const socket of sockets) socket.terminate()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

function audioFrame(header: Record<string, unknown>, payload: Buffer): Buffer {
  const encoded = Buffer.from(JSON.stringify(header))
  const frame = Buffer.alloc(4 + encoded.length + payload.length)
  frame.writeUInt32BE(encoded.length, 0)
  encoded.copy(frame, 4)
  payload.copy(frame, 4 + encoded.length)
  return frame
}

function samples(...values: number[]): Buffer {
  const buffer = Buffer.alloc(values.length * 4)
  values.forEach((value, index) => buffer.writeFloatLE(value, index * 4))
  return buffer
}

function testEnv(root: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    HOME: root,
    XDG_CONFIG_HOME: `${root}/xdg`,
    BLAB_CONFIG_DIR: `${root}/blab`,
    ...extra,
  }
}

function createApi(env: NodeJS.ProcessEnv) {
  const voice = new VoiceService({ env })
  const deps = {
    harness: {},
    info: { version: '0.1.0', protocol: 1 },
    startedAt: Date.now(),
    canAccess: () => true,
    sessionCount: () => 0,
    voice: () => voice,
    log: () => undefined,
  } as unknown as ApiDependencies
  return createApiApp(deps, { token: 'secret' })
}

function request(
  api: ReturnType<typeof createApi>,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers)
  if (!headers.has('authorization')) headers.set('authorization', 'Bearer secret')
  return api.fetch(new Request(`http://clara.local${path}`, { ...init, headers }))
}

function speechRequest(
  api: ReturnType<typeof createApi>,
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<Response> {
  return request(api, '/v1/voice/speech', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  })
}

async function readNdjson(response: Response): Promise<Array<Record<string, unknown>>> {
  const text = await response.text()
  return text
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>)
}

async function readFirstEvent(response: Response): Promise<{
  events: Array<Record<string, unknown>>
  reader: ReadableStreamDefaultReader<Uint8Array>
}> {
  if (!response.body) throw new Error('response has no body')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  while (!text.includes('\n')) {
    const chunk = await reader.read()
    if (chunk.done) break
    text += decoder.decode(chunk.value, { stream: true })
  }
  const line = text.split('\n')[0] ?? ''
  return { events: line.trim() ? [JSON.parse(line) as Record<string, unknown>] : [], reader }
}

async function waitFor(check: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('timed out waiting for condition')
}

describe('hub voice capabilities route', () => {
  it('normalizes Blab capabilities and exposes the OpenAPI voice routes', async () => {
    const fake = await startFakeBlab()
    const api = createApi(
      testEnv('/tmp/clara-voice-test-none', {
        BLAB_URL: fake.url,
        BLAB_TOKEN: fake.token,
      })
    )

    const response = await request(api, '/v1/voice/capabilities')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      backend: {
        id: 'blab',
        name: 'Blab',
        description: 'Blab speaks text on the computer running the hub.',
        version: '0.1.0',
      },
      voices: [
        { id: 'af_heart', name: 'Heart', language: 'en-US', gender: 'female' },
        { id: 'bf_emma', name: 'Emma', language: 'en-GB', gender: 'female' },
      ],
      defaultVoice: 'af_heart',
      speed: { min: 0.5, max: 2, default: 1 },
      sampleRate: 24000,
      outputs: ['device', 'stream'],
      audioFormat: { encoding: 'f32le', sampleRate: 24000, channels: 1 },
    })

    const openapi = await request(api, '/openapi.json')
    const document = (await openapi.json()) as {
      paths: Record<string, unknown>
      components: { schemas: Record<string, unknown> }
      tags?: Array<{ name: string }>
    }
    expect(document.paths['/v1/voice/capabilities']).toBeDefined()
    expect(document.paths['/v1/voice/speech']).toBeDefined()
    expect(document.paths['/v1/voice/speech/{utteranceId}/stop']).toBeDefined()
    expect(document.components.schemas.VoiceCapabilities).toBeDefined()
    expect(document.components.schemas.VoiceSpeechEvent).toBeDefined()
    expect(document.tags?.some((tag) => tag.name === 'voice')).toBe(true)
  })

  it('maps missing configuration, unauthorized, not-ready, and unreachable errors', async () => {
    const missing = createApi(testEnv('/tmp/clara-voice-test-missing'))
    const missingResponse = await request(missing, '/v1/voice/capabilities')
    expect(missingResponse.status).toBe(503)
    expect(await missingResponse.json()).toMatchObject({
      error: {
        code: 'voice_not_configured',
        message: expect.stringContaining('Blab is not set up'),
      },
    })

    const unauthorizedFake = await startFakeBlab()
    const unauthorized = createApi(
      testEnv('/tmp/clara-voice-test-auth', {
        BLAB_URL: unauthorizedFake.url,
        BLAB_TOKEN: 'wrong-token',
      })
    )
    const unauthorizedResponse = await request(unauthorized, '/v1/voice/capabilities')
    expect(unauthorizedResponse.status).toBe(502)
    expect(await unauthorizedResponse.json()).toMatchObject({
      error: { code: 'voice_unauthorized' },
    })

    const notReadyFake = await startFakeBlab({ capabilityStatus: 503 })
    const notReady = createApi(
      testEnv('/tmp/clara-voice-test-ready', {
        BLAB_URL: notReadyFake.url,
        BLAB_TOKEN: notReadyFake.token,
      })
    )
    const notReadyResponse = await request(notReady, '/v1/voice/capabilities')
    expect(notReadyResponse.status).toBe(503)
    expect(await notReadyResponse.json()).toMatchObject({
      error: { code: 'voice_not_ready' },
    })

    const invalidFake = await startFakeBlab({ capabilitiesRaw: 'not-json' })
    const invalid = createApi(
      testEnv('/tmp/clara-voice-test-invalid', {
        BLAB_URL: invalidFake.url,
        BLAB_TOKEN: invalidFake.token,
      })
    )
    const invalidResponse = await request(invalid, '/v1/voice/capabilities')
    expect(invalidResponse.status).toBe(503)
    expect(await invalidResponse.json()).toMatchObject({
      error: { code: 'voice_not_ready' },
    })

    const unreachable = createApi(
      testEnv('/tmp/clara-voice-test-down', {
        BLAB_URL: 'http://127.0.0.1:1',
        BLAB_TOKEN: 'token',
      })
    )
    const unreachableResponse = await request(unreachable, '/v1/voice/capabilities')
    expect(unreachableResponse.status).toBe(503)
    expect(await unreachableResponse.json()).toMatchObject({
      error: { code: 'voice_unavailable' },
    })
  })
})

describe('hub voice speech stream', () => {
  it('forwards device events with segment timings and sends no audio to the client', async () => {
    const fake = await startFakeBlab({
      onSpeech(connection, frame) {
        if (frame.type === 'start') {
          connection.sendJson({
            type: 'started',
            utteranceId: frame.utteranceId,
            output: 'device',
            sampleRate: 24000,
            format: 'f32le',
          })
        }
        if (frame.type === 'end') {
          connection.sendJson({
            type: 'segment',
            utteranceId: frame.utteranceId,
            index: 0,
            text: 'Hello world.',
            start: 0,
            duration: 0.4,
            sourceStart: 0,
            sourceEnd: 12,
            words: [
              { text: 'Hello', start: 0, end: 0.2, startOffset: 0, endOffset: 5 },
              { text: 'world.', start: 0.2, end: 0.4, startOffset: 6, endOffset: 12 },
            ],
          })
          // Binary frames are reserved for stream output; device mode must drop them.
          connection.sendBinaryFrame(
            {
              utteranceId: frame.utteranceId,
              seq: 0,
              encoding: 'f32le',
              sampleRate: 24000,
              channels: 1,
              timestamp: 0,
            },
            samples(0.25)
          )
          connection.sendJson({
            type: 'segment',
            utteranceId: frame.utteranceId,
            index: 1,
            text: 'Next.',
            start: 0.4,
            duration: 0.2,
            sourceStart: 13,
            sourceEnd: 18,
            words: [{ text: 'Next.', start: 0.4, end: 0.6, startOffset: 13, endOffset: 18 }],
          })
          connection.sendJson({ type: 'ended', utteranceId: frame.utteranceId })
        }
      },
    })
    const env = testEnv('/tmp/clara-voice-test-device', {
      BLAB_URL: fake.url,
      BLAB_TOKEN: fake.token,
    })
    const api = createApi(env)

    const response = await speechRequest(api, {
      utteranceId: 'u1',
      text: 'Hello world. Next.',
      voice: 'af_heart',
      speed: 1.1,
      output: 'device',
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/x-ndjson; charset=utf-8')

    const events = await readNdjson(response)
    expect(events).toEqual([
      {
        type: 'started',
        utteranceId: 'u1',
        output: 'device',
        sampleRate: 24000,
        format: 'f32le',
        channels: 1,
      },
      {
        type: 'segment',
        utteranceId: 'u1',
        index: 0,
        text: 'Hello world.',
        start: 0,
        duration: 0.4,
        sourceStart: 0,
        sourceEnd: 12,
        words: [
          { text: 'Hello', start: 0, end: 0.2, startOffset: 0, endOffset: 5 },
          { text: 'world.', start: 0.2, end: 0.4, startOffset: 6, endOffset: 12 },
        ],
      },
      {
        type: 'segment',
        utteranceId: 'u1',
        index: 1,
        text: 'Next.',
        start: 0.4,
        duration: 0.2,
        sourceStart: 13,
        sourceEnd: 18,
        words: [{ text: 'Next.', start: 0.4, end: 0.6, startOffset: 13, endOffset: 18 }],
      },
      { type: 'ended', utteranceId: 'u1' },
    ])
    expect(events.some((event) => event.type === 'audio')).toBe(false)
    expect(fake.connections[0]?.frames).toEqual([
      { type: 'start', utteranceId: 'u1', voice: 'af_heart', speed: 1.1, output: 'device' },
      { type: 'append', utteranceId: 'u1', text: 'Hello world. Next.' },
      { type: 'end', utteranceId: 'u1' },
    ])
  })

  it('streams ordered base64 audio frames with timestamps and sequence numbers', async () => {
    const firstSamples = samples(0.25, -0.5)
    const secondSamples = samples(0.75)
    const fake = await startFakeBlab({
      onSpeech(connection, frame) {
        if (frame.type === 'start') {
          connection.sendJson({
            type: 'started',
            utteranceId: frame.utteranceId,
            output: 'stream',
            sampleRate: 24000,
            format: 'f32le',
          })
        }
        if (frame.type === 'end') {
          connection.sendJson({
            type: 'segment',
            utteranceId: frame.utteranceId,
            index: 1,
            text: 'Hello.',
            start: 0,
            duration: 0.2,
            sourceStart: 0,
            sourceEnd: 6,
            words: [{ text: 'Hello.', start: 0, end: 0.2, startOffset: 0, endOffset: 6 }],
          })
          connection.sendBinaryFrame(
            {
              utteranceId: frame.utteranceId,
              seq: 0,
              encoding: 'f32le',
              sampleRate: 24000,
              channels: 1,
              timestamp: 0,
            },
            firstSamples
          )
          connection.sendJson({
            type: 'segment',
            utteranceId: frame.utteranceId,
            index: 2,
            text: 'World.',
            start: 0.2,
            duration: 0.1,
            sourceStart: 7,
            sourceEnd: 13,
            words: [{ text: 'World.', start: 0.2, end: 0.3, startOffset: 7, endOffset: 13 }],
          })
          connection.sendBinaryFrame(
            {
              utteranceId: frame.utteranceId,
              seq: 1,
              encoding: 'f32le',
              sampleRate: 24000,
              channels: 1,
              timestamp: 0.2,
            },
            secondSamples
          )
          connection.sendJson({ type: 'ended', utteranceId: frame.utteranceId })
        }
      },
    })
    const api = createApi(
      testEnv('/tmp/clara-voice-test-stream', {
        BLAB_URL: fake.url,
        BLAB_TOKEN: fake.token,
      })
    )

    const response = await speechRequest(api, {
      utteranceId: 'u1',
      text: 'Hello. World.',
      output: 'stream',
    })
    expect(response.status).toBe(200)
    const events = await readNdjson(response)
    expect(events.map((event) => event.type)).toEqual([
      'started',
      'segment',
      'audio',
      'segment',
      'audio',
      'ended',
    ])
    expect(events[0]).toMatchObject({ output: 'stream', sampleRate: 24000, format: 'f32le' })
    expect(events[2]).toEqual({
      type: 'audio',
      utteranceId: 'u1',
      seq: 0,
      timestamp: 0,
      encoding: 'f32le',
      sampleRate: 24000,
      channels: 1,
      data: firstSamples.toString('base64'),
    })
    expect(events[4]).toEqual({
      type: 'audio',
      utteranceId: 'u1',
      seq: 1,
      timestamp: 0.2,
      encoding: 'f32le',
      sampleRate: 24000,
      channels: 1,
      data: secondSamples.toString('base64'),
    })
    expect(Buffer.from(String(events[2]?.data), 'base64')).toEqual(firstSamples)
    expect(fake.connections[0]?.frames[0]).toEqual({
      type: 'start',
      utteranceId: 'u1',
      voice: 'af_heart',
      speed: 1,
      output: 'stream',
    })
  })

  it('validates the body, voice, speed, and advertised output before connecting', async () => {
    const fake = await startFakeBlab({
      capabilities: capabilityBody({ outputs: ['device'] }),
    })
    const api = createApi(
      testEnv('/tmp/clara-voice-test-validate', {
        BLAB_URL: fake.url,
        BLAB_TOKEN: fake.token,
      })
    )

    const invalid = await speechRequest(api, {
      utteranceId: 'u1',
      text: 'Hello.',
      extra: true,
    })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ error: { code: 'invalid_body' } })

    const missingText = await speechRequest(api, { utteranceId: 'u1' })
    expect(missingText.status).toBe(400)
    expect(await missingText.json()).toMatchObject({ error: { code: 'invalid_body' } })

    const badOutput = await speechRequest(api, {
      utteranceId: 'u1',
      text: 'Hello.',
      output: 'stream',
    })
    expect(badOutput.status).toBe(400)
    expect(await badOutput.json()).toMatchObject({
      error: { code: 'voice_unsupported_output' },
    })

    const badVoice = await speechRequest(api, {
      utteranceId: 'u1',
      text: 'Hello.',
      voice: 'nobody',
    })
    expect(badVoice.status).toBe(400)
    expect(await badVoice.json()).toMatchObject({ error: { code: 'voice_unsupported_voice' } })

    const badSpeed = await speechRequest(api, {
      utteranceId: 'u1',
      text: 'Hello.',
      speed: 3,
    })
    expect(badSpeed.status).toBe(400)
    expect(await badSpeed.json()).toMatchObject({ error: { code: 'voice_invalid_speed' } })
    expect(fake.connections).toHaveLength(0)
  })

  it('maps a refused Blab speech handshake and forwards runtime Blab errors', async () => {
    const refused = await startFakeBlab({ speechStatus: 401 })
    const refusedApi = createApi(
      testEnv('/tmp/clara-voice-test-refused', {
        BLAB_URL: refused.url,
        BLAB_TOKEN: refused.token,
      })
    )
    const refusedResponse = await speechRequest(refusedApi, {
      utteranceId: 'u1',
      text: 'Hello.',
    })
    expect(refusedResponse.status).toBe(502)
    expect(await refusedResponse.json()).toMatchObject({
      error: { code: 'voice_unauthorized' },
    })

    const runtimeError = await startFakeBlab({
      onSpeech(connection, frame) {
        if (frame.type !== 'start') return
        connection.sendJson({
          type: 'error',
          utteranceId: frame.utteranceId,
          code: 'synthesis-failed',
          message: 'No voice model is installed.',
        })
      },
    })
    const runtimeApi = createApi(
      testEnv('/tmp/clara-voice-test-runtime-error', {
        BLAB_URL: runtimeError.url,
        BLAB_TOKEN: runtimeError.token,
      })
    )
    const errorResponse = await speechRequest(runtimeApi, {
      utteranceId: 'u1',
      text: 'Hello.',
      output: 'device',
    })
    expect(errorResponse.status).toBe(200)
    expect(await readNdjson(errorResponse)).toEqual([
      {
        type: 'error',
        utteranceId: 'u1',
        code: 'synthesis-failed',
        message: 'No voice model is installed.',
      },
    ])
  })

  it('reports malformed Blab events and malformed audio frames as terminal errors', async () => {
    const fake = await startFakeBlab({
      onSpeech(connection, frame) {
        if (frame.type === 'start') {
          connection.sendJson({
            type: 'started',
            utteranceId: frame.utteranceId,
            output: 'stream',
            sampleRate: 24000,
            format: 'f32le',
          })
        }
        if (frame.type === 'end') {
          connection.socket.send(Buffer.from([0, 0, 0, 2, 123, 125]))
        }
      },
    })
    const api = createApi(
      testEnv('/tmp/clara-voice-test-bad-frame', {
        BLAB_URL: fake.url,
        BLAB_TOKEN: fake.token,
      })
    )
    const response = await speechRequest(api, {
      utteranceId: 'u1',
      text: 'Hello.',
      output: 'stream',
    })
    const events = await readNdjson(response)
    expect(events.at(-1)).toMatchObject({
      type: 'error',
      utteranceId: 'u1',
      code: 'invalid-audio-frame',
    })
  })

  it('sends Blab stop and closes its socket when the client aborts device playback', async () => {
    let markStarted = (): void => undefined
    const startedSent = new Promise<void>((resolve) => {
      markStarted = resolve
    })
    const fake = await startFakeBlab({
      onSpeech(connection, frame) {
        if (frame.type === 'start') {
          connection.sendJson({
            type: 'started',
            utteranceId: frame.utteranceId,
            output: 'device',
            sampleRate: 24000,
            format: 'f32le',
          })
          markStarted()
        }
      },
    })
    const api = createApi(
      testEnv('/tmp/clara-voice-test-abort', {
        BLAB_URL: fake.url,
        BLAB_TOKEN: fake.token,
      })
    )
    const controller = new AbortController()
    const response = await speechRequest(
      api,
      { utteranceId: 'u1', text: 'Hello.', output: 'device' },
      controller.signal
    )
    expect(response.status).toBe(200)
    const first = await readFirstEvent(response)
    expect(first.events).toEqual([
      {
        type: 'started',
        utteranceId: 'u1',
        output: 'device',
        sampleRate: 24000,
        format: 'f32le',
        channels: 1,
      },
    ])
    await startedSent
    const connection = fake.connections[0]
    expect(connection).toBeDefined()
    controller.abort()
    await waitFor(
      () => connection!.frames.some((frame) => frame.type === 'stop') && connection!.closed
    )
    expect(connection!.frames.at(-1)).toEqual({ type: 'stop', utteranceId: 'u1' })
    await first.reader.cancel().catch(() => undefined)
  })

  it('stops a live utterance through the explicit stop route and emits cancelled', async () => {
    const fake = await startFakeBlab({
      onSpeech(connection, frame) {
        if (frame.type === 'start') {
          connection.sendJson({
            type: 'started',
            utteranceId: frame.utteranceId,
            output: 'device',
            sampleRate: 24000,
            format: 'f32le',
          })
        }
        if (frame.type === 'stop') {
          connection.sendJson({ type: 'cancelled', utteranceId: frame.utteranceId })
        }
      },
    })
    const api = createApi(
      testEnv('/tmp/clara-voice-test-stop', {
        BLAB_URL: fake.url,
        BLAB_TOKEN: fake.token,
      })
    )
    const response = await speechRequest(api, {
      utteranceId: 'u1',
      text: 'Hello.',
      output: 'device',
    })
    expect(response.status).toBe(200)
    const first = await readFirstEvent(response)
    expect(first.events[0]).toMatchObject({ type: 'started' })

    const stop = await request(api, '/v1/voice/speech/u1/stop', { method: 'POST' })
    expect(stop.status).toBe(200)
    expect(await stop.json()).toEqual({ stopped: true })

    const decoder = new TextDecoder()
    let rest = ''
    while (true) {
      const chunk = await first.reader.read()
      if (chunk.done) break
      rest += decoder.decode(chunk.value, { stream: true })
    }
    rest += decoder.decode()
    const events = [
      ...first.events,
      ...rest
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line) as Record<string, unknown>),
    ]
    expect(events.at(-1)).toEqual({ type: 'cancelled', utteranceId: 'u1' })

    const again = await request(api, '/v1/voice/speech/u1/stop', { method: 'POST' })
    expect(await again.json()).toEqual({ stopped: false })
  })
})
