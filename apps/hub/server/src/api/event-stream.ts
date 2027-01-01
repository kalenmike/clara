import type { ClaraEvent } from '@clara/api-contract'
import type { HarnessMetadataStore } from '../harness/metadata.ts'

/** The client watchdog treats 15 seconds as the heartbeat cadence. */
export const EVENT_HEARTBEAT_MS = 15_000
const DEFAULT_MAX_QUEUED_FRAMES = 256
const HEARTBEAT_FRAME = ': heartbeat\n\n'

export type EventStreamOptions = {
  heartbeatMs?: number
  /** Frames buffered for one client before it is disconnected. */
  maxQueued?: number
  /** Called exactly once when the stream ends, aborts, or overflows. */
  onClose?: () => void
}

export type EventStream = {
  response: Response
  /** Write one mapped event; a client that falls behind is disconnected. */
  send: (event: ClaraEvent) => void
  /** End the stream cleanly. */
  close: () => void
}

/**
 * A bounded SSE writer for one hub client. The hub fan-out pushes events in;
 * the queue is drained by the HTTP response. A client that cannot keep up is
 * errored out so it reconnects and re-fetches history instead of growing an
 * unbounded buffer in the hub. A comment heartbeat keeps the client watchdog
 * from treating an idle stream as half-open.
 */
export function createEventStream(options: EventStreamOptions = {}): EventStream {
  const encoder = new TextEncoder()
  const heartbeatMs = options.heartbeatMs ?? EVENT_HEARTBEAT_MS
  const maxQueued = options.maxQueued ?? DEFAULT_MAX_QUEUED_FRAMES
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let closed = false

  const teardown = (): void => {
    if (closed) return
    closed = true
    if (heartbeat !== undefined) {
      clearInterval(heartbeat)
      heartbeat = undefined
    }
    options.onClose?.()
  }

  const fail = (): void => {
    if (closed) return
    teardown()
    try {
      controller?.error(new Error('The event stream consumer fell behind'))
    } catch {
      // The stream may already be closed.
    }
  }

  const enqueue = (frame: string): void => {
    if (closed || !controller) return
    // desiredSize is the remaining bounded queue. A non-positive value means
    // this client is not reading fast enough; drop it instead of buffering.
    if ((controller.desiredSize ?? 1) <= 0) {
      fail()
      return
    }
    try {
      controller.enqueue(encoder.encode(frame))
    } catch {
      fail()
    }
  }

  const stream = new ReadableStream<Uint8Array>(
    {
      start(value) {
        controller = value
        heartbeat = setInterval(() => {
          if (closed) return
          if ((controller?.desiredSize ?? 1) <= 0) {
            fail()
            return
          }
          try {
            controller?.enqueue(encoder.encode(HEARTBEAT_FRAME))
          } catch {
            fail()
          }
        }, heartbeatMs)
        heartbeat.unref?.()
      },
      cancel() {
        teardown()
      },
    },
    { highWaterMark: maxQueued }
  )

  return {
    response: new Response(stream, {
      headers: {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      },
    }),
    send(event) {
      enqueue(`data: ${JSON.stringify(event)}\n\n`)
    },
    close() {
      if (closed) return
      teardown()
      try {
        controller?.close()
      } catch {
        // The consumer may already have closed the stream.
      }
    },
  }
}

type ThreadIdMetadata = Pick<HarnessMetadataStore, 'ensureThread'> &
  Partial<Pick<HarnessMetadataStore, 'publicIdForThread'>>

/**
 * Map app-facing thread IDs on an event to public hub IDs. The hub fan-out
 * shares one event object across consumers (Push still needs harness IDs), so
 * this always builds a copy rather than mutating the frame. A
 * per-harness cache keeps text deltas from reading SQLite for every token.
 */
export function createThreadIdMapper(
  metadata: ThreadIdMetadata
): (harnessID: string, event: ClaraEvent) => ClaraEvent | undefined {
  const cache = new Map<string, Map<string, string>>()

  const existingId = (harnessID: string, harnessThreadID: string): string | undefined => {
    const cached = cache.get(harnessID)?.get(harnessThreadID)
    if (cached) return cached
    const stored = metadata.publicIdForThread?.(harnessID, harnessThreadID)
    if (!stored) return undefined
    let threads = cache.get(harnessID)
    if (!threads) {
      threads = new Map()
      cache.set(harnessID, threads)
    }
    threads.set(harnessThreadID, stored)
    return stored
  }

  const publicId = (harnessID: string, harnessThreadID: string): string => {
    const known = existingId(harnessID, harnessThreadID)
    if (known) return known
    let threads = cache.get(harnessID)
    if (!threads) {
      threads = new Map()
      cache.set(harnessID, threads)
    }
    const id = metadata.ensureThread(harnessID, harnessThreadID)
    threads.set(harnessThreadID, id)
    return id
  }

  return (harnessID, event) => {
    const data = asRecord(event.data)
    if (!data) return event

    if (event.type === 'thread.deleted' && typeof data.threadID === 'string') {
      const threadID = existingId(harnessID, data.threadID)
      if (!threadID) return undefined
      return {
        ...event,
        data: { ...data, threadID, harnessThreadID: data.threadID },
      } as ClaraEvent
    }

    let mapped: Record<string, unknown> | undefined
    const writable = (): Record<string, unknown> => (mapped ??= { ...data })

    if (typeof data.threadID === 'string') {
      const harnessThreadID = data.threadID
      writable().threadID = publicId(harnessID, harnessThreadID)
      writable().harnessThreadID = harnessThreadID
    }

    if (
      (event.type === 'thread.created' || event.type === 'thread.forked') &&
      typeof data.parentID === 'string'
    ) {
      writable().parentID = publicId(harnessID, data.parentID)
    }

    if (event.type === 'form.created') {
      const form = asRecord(data.form)
      if (form && typeof form.threadID === 'string') {
        const harnessThreadID = form.threadID
        writable().form = { ...form, threadID: publicId(harnessID, harnessThreadID) }
        writable().harnessThreadID = harnessThreadID
      }
    }

    if (event.type === 'thread.inbox.delivered') {
      const item = asRecord(data.item)
      if (item && typeof item.threadID === 'string') {
        writable().item = { ...item, threadID: publicId(harnessID, item.threadID) }
      }
    }

    return mapped ? ({ ...event, data: mapped } as ClaraEvent) : event
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}
