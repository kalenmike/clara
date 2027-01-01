import { describe, expect, it } from 'vitest'
import { ClaraApiError, createClaraClient } from '../src/index.ts'

function streamResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        controller.close()
      },
    }),
    {
      status,
      headers: { 'content-type': 'text/event-stream' },
    }
  )
}

describe('Clara API event stream', () => {
  it('parses split SSE frames and reports activity', async () => {
    let activity = 0
    const fetch = async (): Promise<Response> =>
      streamResponse([
        ': keepalive\n\n',
        'data: {"type":"thread.idle","data":{"threadID":"s1"}}\n',
        '\ndata: {"type":"thread.viewed","data":{"threadID":"s1"}}\n\n',
      ])
    const client = createClaraClient({ fetch: fetch as typeof globalThis.fetch })

    const events: unknown[] = []
    for await (const event of client.event.subscribe({
      harnessID: 'harness-a',
      onActivity: () => (activity += 1),
    })) {
      events.push(event)
    }

    expect(events).toEqual([
      { type: 'thread.idle', data: { threadID: 's1' } },
      { type: 'thread.viewed', data: { threadID: 's1' } },
    ])
    expect(activity).toBe(3)
  })

  it('scopes the event stream to one harness', async () => {
    let seen: string | undefined
    const fetch = async (input: RequestInfo | URL): Promise<Response> => {
      seen = String(input)
      return streamResponse(['data: {"type":"thread.idle","data":{"threadID":"s1"}}\n\n'])
    }
    const client = createClaraClient({ fetch: fetch as typeof globalThis.fetch })

    for await (const _event of client.event.subscribe({ harnessID: 'h1' })) {
      // Consume the stream so the request completes.
    }

    expect(seen).toBe('http://clara.api/v1/events?harnessID=h1')
  })

  it('subscribes to hub-wide public events without a harness query', async () => {
    let seen: string | undefined
    const fetch = async (input: RequestInfo | URL): Promise<Response> => {
      seen = String(input)
      return streamResponse([
        'data: {"type":"thread.deleted","data":{"threadID":"public-harness-a-t1"}}\n\n',
      ])
    }
    const client = createClaraClient({ fetch: fetch as typeof globalThis.fetch })

    for await (const _event of client.event.subscribe({})) {
      // Consume the stream so the request completes.
    }

    expect(seen).toBe('http://clara.api/v1/events')
  })

  it('throws a typed error when the stream fails', async () => {
    const fetch = async (): Promise<Response> =>
      new Response(JSON.stringify({ error: { code: 'disabled', message: 'off' } }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      })
    const client = createClaraClient({ fetch: fetch as typeof globalThis.fetch })

    const iterator = client.event.subscribe({ harnessID: 'harness-a' })[Symbol.asyncIterator]()
    await expect(iterator.next()).rejects.toBeInstanceOf(ClaraApiError)
  })
})
