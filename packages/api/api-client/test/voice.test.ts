import { describe, expect, it } from 'vitest'
import {
  ClaraApiError,
  createClaraClient,
  parseVoiceSpeechLine,
  parseVoiceSpeechStream,
} from '../src/index.ts'

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function ndjsonStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
}

describe('voice API client', () => {
  it('reads capabilities and stops an utterance by id', async () => {
    const requests: Array<{ method: string; url: string; headers: Headers }> = []
    const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const request = new Request(input, init)
      requests.push({ method: request.method, url: request.url, headers: request.headers })
      if (request.url.endsWith('/stop')) return json({ stopped: true })
      return json({
        backend: { id: 'blab', name: 'Blab', description: 'Speaks.' },
        voices: [{ id: 'af_heart', name: 'Heart' }],
        defaultVoice: 'af_heart',
        speed: { min: 0.5, max: 2, default: 1 },
        sampleRate: 24000,
        outputs: ['device'],
      })
    }
    const client = createClaraClient({
      fetch: fetch as typeof globalThis.fetch,
      headers: { authorization: 'Bearer secret' },
    })

    await expect(client.voice.capabilities()).resolves.toMatchObject({
      defaultVoice: 'af_heart',
      outputs: ['device'],
    })
    await expect(client.voice.stop({ utteranceId: 'u/1' })).resolves.toEqual({ stopped: true })
    expect(requests.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      'GET http://clara.api/v1/voice/capabilities',
      'POST http://clara.api/v1/voice/speech/u%2F1/stop',
    ])
    expect(requests[0]?.headers.get('authorization')).toBe('Bearer secret')
  })

  it('streams split NDJSON speech events and reports activity', async () => {
    let seenRequest: Request | undefined
    const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      seenRequest = new Request(input, init)
      return new Response(
        ndjsonStream([
          '{"type":"started","utteranceId":"u1","output":"stream","sampleRate":24000,"format":"f32le"}\n{"type":"seg',
          'ment","utteranceId":"u1","index":1,"text":"Hi.","start":0,"duration":0.1,"sourceStart":0,"sourceEnd":3,"words":[]}\n',
          '{"type":"audio","utteranceId":"u1","seq":0,"timestamp":0,"encoding":"f32le","sampleRate":24000,"channels":1,"data":"AAAA"}\n{"type":"ended","utteranceId":"u1"}',
        ]),
        { status: 200, headers: { 'content-type': 'application/x-ndjson' } }
      )
    }
    const client = createClaraClient({
      fetch: fetch as typeof globalThis.fetch,
      headers: { authorization: 'Bearer secret' },
    })
    const events = []
    let activity = 0
    for await (const event of client.voice.speech(
      { utteranceId: 'u1', text: 'Hi.', voice: 'af_heart', speed: 1, output: 'stream' },
      { onActivity: () => (activity += 1) }
    )) {
      events.push(event)
    }
    expect(events.map((event) => event.type)).toEqual(['started', 'segment', 'audio', 'ended'])
    expect(activity).toBe(3)
    expect(seenRequest?.method).toBe('POST')
    expect(seenRequest?.url).toBe('http://clara.api/v1/voice/speech')
    expect(seenRequest?.headers.get('content-type')).toBe('application/json')
    expect(seenRequest?.headers.get('accept')).toBe('application/x-ndjson')
    expect(seenRequest?.headers.get('authorization')).toBe('Bearer secret')
    expect(JSON.parse(await seenRequest!.text())).toEqual({
      utteranceId: 'u1',
      text: 'Hi.',
      voice: 'af_heart',
      speed: 1,
      output: 'stream',
    })
  })

  it('cancels the response body when the consumer stops iterating', async () => {
    let cancelled = false
    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            '{"type":"started","utteranceId":"u1","output":"device","sampleRate":24000,"format":"f32le"}\n'
          )
        )
      },
      cancel() {
        cancelled = true
      },
    })
    const fetch = async (): Promise<Response> =>
      new Response(body, { status: 200, headers: { 'content-type': 'application/x-ndjson' } })
    const client = createClaraClient({ fetch: fetch as typeof globalThis.fetch })
    const iterator = client.voice
      .speech({
        utteranceId: 'u1',
        text: 'Hello.',
        output: 'device',
      })
      [Symbol.asyncIterator]()
    expect((await iterator.next()).value).toMatchObject({ type: 'started', utteranceId: 'u1' })
    await iterator.return?.()
    expect(cancelled).toBe(true)
  })

  it('maps speech API failures to typed client errors', async () => {
    const fetch = async (): Promise<Response> =>
      json({ error: { code: 'voice_not_configured', message: 'Start Blab first.' } }, 503)
    const client = createClaraClient({ fetch: fetch as typeof globalThis.fetch })
    let error: unknown
    try {
      for await (const _event of client.voice.speech({
        utteranceId: 'u1',
        text: 'Hello.',
      })) {
        // Should not yield.
      }
    } catch (cause) {
      error = cause
    }
    expect(error).toBeInstanceOf(ClaraApiError)
    expect(error).toMatchObject({
      status: 503,
      code: 'voice_not_configured',
      message: 'Start Blab first.',
    })
  })

  it('parses single NDJSON lines and rejects malformed events', async () => {
    expect(parseVoiceSpeechLine('')).toBeUndefined()
    expect(parseVoiceSpeechLine('{"type":"ended","utteranceId":"u1"}')).toEqual({
      type: 'ended',
      utteranceId: 'u1',
    })
    expect(() => parseVoiceSpeechLine('not json')).toThrow(/valid JSON/)
    expect(() => parseVoiceSpeechLine('{"type":"future","utteranceId":"u1"}')).toThrow(
      /cannot read/
    )
    await expect(async () => {
      for await (const _event of parseVoiceSpeechStream(
        ndjsonStream(['{"type":"audio","utteranceId":"u1","seq":-1}\n'])
      )) {
        // Should throw.
      }
    }).rejects.toThrow(/cannot read/)
  })
})
