export type CapturedRequest = {
  method: string
  url: URL
  headers: Headers
  body: string | undefined
  signal: AbortSignal | undefined
}

export type FakeFetch = typeof globalThis.fetch

export function createFakeFetch(
  handler: (request: CapturedRequest) => Response | Promise<Response>
): { fetch: FakeFetch; requests: CapturedRequest[] } {
  const requests: CapturedRequest[] = []
  const fetch: FakeFetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const request: CapturedRequest = {
      method: init?.method ?? 'GET',
      url,
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? init.body : undefined,
      signal: init?.signal ?? undefined,
    }
    requests.push(request)
    return handler(request)
  }
  return { fetch, requests }
}

export function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

export function emptyResponse(status = 204): Response {
  return new Response(null, { status })
}

/** A controllable upstream OpenCode event stream for SSE tests. */
export function createEventBackend() {
  const encoder = new TextEncoder()
  let signal: AbortSignal | undefined
  let streamController: ReadableStreamDefaultController<Uint8Array> | undefined
  let resolveStarted!: () => void
  const started = new Promise<void>((resolve) => {
    resolveStarted = resolve
  })
  const { fetch, requests } = createFakeFetch((request) => {
    signal = request.signal
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller
          resolveStarted()
          request.signal?.addEventListener(
            'abort',
            () => {
              try {
                controller.error(new Error('Aborted'))
              } catch {
                // The stream may already be closed.
              }
            },
            { once: true }
          )
        },
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } }
    )
  })
  return {
    fetch,
    requests,
    get signal() {
      return signal
    },
    started,
    send(event: unknown) {
      streamController?.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
    },
    close() {
      try {
        streamController?.close()
      } catch {
        // The stream may already be closed.
      }
    },
  }
}

/** Read non-comment SSE data frames from a response body in order. */
export function createSseReader(reader: ReadableStreamDefaultReader<Uint8Array>) {
  const decoder = new TextDecoder()
  let buffer = ''
  return {
    async next(): Promise<Record<string, unknown>> {
      for (;;) {
        const separator = buffer.indexOf('\n\n')
        if (separator >= 0) {
          const frame = buffer.slice(0, separator)
          buffer = buffer.slice(separator + 2)
          if (!frame.startsWith('data: ')) continue
          return JSON.parse(frame.slice('data: '.length)) as Record<string, unknown>
        }
        const { value, done } = await reader.read()
        if (done) throw new Error('The event stream ended')
        buffer += decoder.decode(value, { stream: true })
      }
    },
  }
}
