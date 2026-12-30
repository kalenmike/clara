import { describe, expect, it, vi } from 'vitest'
import { HarnessEventHub, type HarnessEvent } from '../src/harness/events.ts'
import type { HarnessManager } from '../src/harness/manager.ts'

type StreamHandle = {
  stream: ReadableStream<Uint8Array>
  push: (event: unknown) => void
  close: () => void
  signal: AbortSignal
}

type FakeHarness = {
  harness: HarnessManager
  online: Set<string>
  reachable: Map<string, boolean>
  streams: StreamHandle[]
  probes: string[]
}

function fakeHarness(harnessIDs: string[]): FakeHarness {
  const online = new Set(harnessIDs)
  const reachable = new Map<string, boolean>()
  const streams: StreamHandle[] = []
  const probes: string[] = []
  const connections = harnessIDs.map((harnessID, index) => ({
    id: `connection-${harnessID}`,
    harnessId: harnessID,
    kind: 'opencode',
    label: harnessID,
    transport: 'local' as const,
    online: true,
    capabilities: {},
    credentialConfigured: true,
    createdAt: index + 1,
    updatedAt: index + 1,
  }))

  const harness = {
    list: () =>
      connections.map((connection) => {
        const value = reachable.get(connection.harnessId)
        return {
          ...connection,
          online: online.has(connection.harnessId),
          ...(value === undefined ? {} : { harnessReachable: value }),
        }
      }),
    probeHarnessReachability: async (harnessID: string) => {
      probes.push(harnessID)
    },
    requestFor: async (_harnessID: string, input: { path: string }, signal: AbortSignal) => {
      if (input.path !== '/events') return new Response('{}', { status: 200 })
      const handle = eventStream(signal)
      streams.push(handle)
      return new Response(handle.stream, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      })
    },
  } as unknown as HarnessManager

  return { harness, online, reachable, streams, probes }
}

function eventStream(signal: AbortSignal): StreamHandle {
  const encoder = new TextEncoder()
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined
  let closed = false
  const stream = new ReadableStream<Uint8Array>({
    start(value) {
      controller = value
      signal.addEventListener('abort', () => {
        if (closed) return
        closed = true
        try {
          value.error(new Error('aborted'))
        } catch {
          // The reader may already have released the stream.
        }
      })
    },
  })

  return {
    stream,
    push(event) {
      controller?.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
    },
    close() {
      if (closed) return
      closed = true
      controller?.close()
    },
    signal,
  }
}

async function waitFor(check: () => boolean, timeoutMs = 2_000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for the event hub')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

describe('HarnessEventHub', () => {
  it('holds back intercepted events, reports each open stream, and still publishes', async () => {
    const fake = fakeHarness(['harness-a'])
    const opened: string[] = []
    const hub = new HarnessEventHub({
      harness: fake.harness,
      intercept: ({ event }) => event.type === 'permission.asked',
      onOpen: (harnessID) => opened.push(harnessID),
    })
    const events: string[] = []
    hub.subscribe(({ event }) => events.push(event.type))
    try {
      hub.start()
      await waitFor(() => fake.streams.length === 1)
      const held = { type: 'permission.asked', data: { id: 'p1', threadID: 't' } }
      fake.streams[0]!.push(held)
      fake.streams[0]!.push({ type: 'thread.idle', data: { threadID: 't' } })
      await waitFor(() => events.length === 1)
      expect(events).toEqual(['thread.idle'])
      expect(opened).toEqual(['harness-a'])
      hub.publish({ harnessID: 'harness-a', event: held as unknown as HarnessEvent['event'] })
      expect(events).toEqual(['thread.idle', 'permission.asked'])
    } finally {
      hub.stop()
    }
  })

  it('opens one stream per online harness and fans out events with the harness ID', async () => {
    const fake = fakeHarness(['harness-a', 'harness-b'])
    const hub = new HarnessEventHub({ harness: fake.harness })
    const events: HarnessEvent[] = []
    hub.subscribe((frame) => events.push(frame))
    try {
      hub.start()
      await waitFor(() => fake.streams.length === 2)

      fake.streams[0]!.push({ type: 'thread.idle', data: { threadID: 'thread-a' } })
      fake.streams[1]!.push({ type: 'thread.idle', data: { threadID: 'thread-b' } })
      await waitFor(() => events.length === 2)

      expect(events.map((frame) => `${frame.harnessID}:${frame.event.type}`).sort()).toEqual(
        ['harness-a:thread.idle', 'harness-b:thread.idle'].sort()
      )
      expect(hub.client('harness-a')).toBeDefined()
      expect(hub.client('harness-b')).toBeDefined()
    } finally {
      hub.stop()
    }
  })

  it('stops delivering to an unsubscribed listener without closing the stream', async () => {
    const fake = fakeHarness(['harness-a'])
    const hub = new HarnessEventHub({ harness: fake.harness })
    const events: HarnessEvent[] = []
    const unsubscribe = hub.subscribe((frame) => events.push(frame))
    try {
      hub.start()
      await waitFor(() => fake.streams.length === 1)
      fake.streams[0]!.push({ type: 'thread.idle', data: { threadID: 'first' } })
      await waitFor(() => events.length === 1)

      unsubscribe()
      fake.streams[0]!.push({ type: 'thread.idle', data: { threadID: 'second' } })
      await new Promise((resolve) => setTimeout(resolve, 50))

      expect(events).toHaveLength(1)
      expect(fake.streams[0]!.signal.aborted).toBe(false)
    } finally {
      hub.stop()
    }
  })

  it('drops an offline harness on sync and keeps the remaining streams', async () => {
    const fake = fakeHarness(['harness-a', 'harness-b'])
    const hub = new HarnessEventHub({ harness: fake.harness })
    try {
      hub.start()
      await waitFor(() => fake.streams.length === 2)

      fake.online.delete('harness-b')
      hub.sync()

      expect(fake.streams[1]!.signal.aborted).toBe(true)
      expect(hub.client('harness-b')).toBeUndefined()
      expect(hub.client('harness-a')).toBeDefined()

      fake.online.add('harness-b')
      hub.sync()
      await waitFor(() => fake.streams.length === 3)
      expect(hub.client('harness-b')).toBeDefined()
    } finally {
      hub.stop()
    }
  })

  it('aborts every stream on stop', async () => {
    const fake = fakeHarness(['harness-a', 'harness-b'])
    const hub = new HarnessEventHub({ harness: fake.harness })
    hub.start()
    await waitFor(() => fake.streams.length === 2)

    hub.stop()

    expect(hub.running).toBe(false)
    expect(fake.streams.every((stream) => stream.signal.aborted)).toBe(true)
    expect(hub.client('harness-a')).toBeUndefined()
    expect(hub.client('harness-b')).toBeUndefined()
  })

  it('does not open a stream for a harness known to be unreachable', async () => {
    const fake = fakeHarness(['harness-a'])
    fake.reachable.set('harness-a', false)
    const hub = new HarnessEventHub({ harness: fake.harness })
    try {
      hub.start()
      await new Promise((resolve) => setTimeout(resolve, 50))

      expect(fake.streams).toHaveLength(0)
      expect(hub.client('harness-a')).toBeUndefined()
    } finally {
      hub.stop()
    }
  })

  it('still streams a harness whose reachability is not known yet', async () => {
    const fake = fakeHarness(['harness-a'])
    const hub = new HarnessEventHub({ harness: fake.harness })
    try {
      hub.start()
      await waitFor(() => fake.streams.length === 1)

      expect(hub.client('harness-a')).toBeDefined()
    } finally {
      hub.stop()
    }
  })

  it('drops a stream when a harness becomes unreachable and restarts it on recovery', async () => {
    const fake = fakeHarness(['harness-a'])
    const hub = new HarnessEventHub({ harness: fake.harness })
    try {
      hub.start()
      await waitFor(() => fake.streams.length === 1)

      fake.reachable.set('harness-a', false)
      hub.sync()

      expect(fake.streams[0]!.signal.aborted).toBe(true)
      expect(hub.client('harness-a')).toBeUndefined()

      fake.reachable.set('harness-a', true)
      hub.sync()
      await waitFor(() => fake.streams.length === 2)
      expect(hub.client('harness-a')).toBeDefined()
    } finally {
      hub.stop()
    }
  })

  it('keeps backing off when a stream answers and then fails immediately', async () => {
    vi.useFakeTimers()
    let attempts = 0
    const probes: string[] = []
    const harness = {
      list: () => [
        {
          id: 'connection-harness-a',
          harnessId: 'harness-a',
          kind: 'opencode',
          label: 'harness-a',
          transport: 'local' as const,
          online: true,
          capabilities: {},
          credentialConfigured: true,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      requestFor: async () => {
        attempts += 1
        return new Response('nope', { status: 502 })
      },
      probeHarnessReachability: async (harnessID: string) => {
        probes.push(harnessID)
      },
    } as unknown as HarnessManager
    const hub = new HarnessEventHub({ harness })
    try {
      hub.start()
      await vi.advanceTimersByTimeAsync(10)
      expect(attempts).toBe(1)

      await vi.advanceTimersByTimeAsync(4_000)

      // A reset on the response head would retry about once a second. Keeping
      // the counter across fast failures grows the backoff window instead.
      expect(attempts).toBeGreaterThanOrEqual(2)
      expect(attempts).toBeLessThanOrEqual(3)
      expect(probes).toContain('harness-a')
    } finally {
      hub.stop()
      vi.useRealTimers()
    }
  })

  it('reconnects after a stream ends', async () => {
    const fake = fakeHarness(['harness-a'])
    const hub = new HarnessEventHub({ harness: fake.harness })
    try {
      hub.start()
      await waitFor(() => fake.streams.length === 1)

      fake.streams[0]!.close()
      await waitFor(() => fake.streams.length === 2, 3_000)

      expect(fake.streams[1]!.signal.aborted).toBe(false)
    } finally {
      hub.stop()
    }
  })
})
