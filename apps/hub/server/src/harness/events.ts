import type { ClaraEvent } from '@clara/api-contract'
import { openEventStream } from '../push/harness.ts'
import { parseSse } from '../push/sse.ts'
import type { HarnessManager } from './manager.ts'
import type { HarnessRequest } from './types.ts'

const STALL_MS = 45_000
const WATCHDOG_MS = 5_000
const MAX_BACKOFF_MS = 30_000
/** How long a stream must survive before its retry counter is reset. */
const STABLE_MS = 10_000

type HarnessStream = {
  harnessID: string
  client: HarnessRequest
  controller: AbortController | null
}

/** One harness event plus the paired harness that emitted it. */
export type HarnessEvent = {
  harnessID: string
  event: ClaraEvent
}

export type HarnessEventListener = (frame: HarnessEvent) => void

export type HarnessEventHubOptions = {
  harness: HarnessManager
  /** See each harness event before consumers do; returning true holds it back. */
  intercept?: (frame: HarnessEvent) => boolean
  /** Runs when a harness stream opens, so state missed while it was down can be read. */
  onOpen?: (harnessID: string) => void
  log?: (message: string, detail?: unknown) => void
}

/**
 * One SSE subscription per online harness, shared by every hub consumer. The
 * hub reconnects with backoff and aborts a stream that stalls so a dead adapter
 * cannot hold a slot forever. Consumers subscribe to the fan-out and never open
 * their own event stream.
 */
export class HarnessEventHub {
  private readonly harness: HarnessManager
  private readonly intercept?: (frame: HarnessEvent) => boolean
  private readonly onOpen?: (harnessID: string) => void
  private readonly log?: (message: string, detail?: unknown) => void
  private readonly listeners = new Set<HarnessEventListener>()
  private readonly publicListeners = new Set<(event: ClaraEvent) => void>()
  private readonly streams = new Map<string, HarnessStream>()
  /** Harnesses whose last stream attempt failed, for one recovery log. */
  private readonly degraded = new Set<string>()
  private stopped = true

  constructor(options: HarnessEventHubOptions) {
    this.harness = options.harness
    this.intercept = options.intercept
    this.onOpen = options.onOpen
    this.log = options.log
  }

  get running(): boolean {
    return !this.stopped
  }

  subscribe(listener: HarnessEventListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Send a hub-originated event, naming the thread by its harness ID, to every consumer. */
  publish(frame: HarnessEvent): void {
    this.dispatch(frame.harnessID, frame.event)
  }

  /** Observe hub-originated events whose thread IDs are already public. */
  subscribePublic(listener: (event: ClaraEvent) => void): () => void {
    this.publicListeners.add(listener)
    return () => {
      this.publicListeners.delete(listener)
    }
  }

  /** Send a hub-originated event with public IDs to every connected client. */
  publishPublic(event: ClaraEvent): void {
    for (const listener of this.publicListeners) {
      try {
        listener(event)
      } catch (cause) {
        this.log?.('public event listener failed', cause)
      }
    }
  }

  /** The request client for one supervised stream, when that harness is online. */
  client(harnessID: string): HarnessRequest | undefined {
    return this.streams.get(harnessID)?.client
  }

  start(): void {
    this.stopped = false
    this.sync()
  }

  stop(): void {
    this.stopped = true
    for (const stream of this.streams.values()) stream.controller?.abort()
    this.streams.clear()
    this.degraded.clear()
  }

  /**
   * Reconcile the supervised streams with the harnesses that are online and not
   * known to be unreachable right now. Reachability is unknown until the first
   * probe, and an unknown harness may stream. When a probe marks a harness
   * unreachable the stream is dropped; when it recovers, `sync` starts it again.
   * Pairing, forgetting, or an adapter reconnect only touches the stream for the
   * harness that changed.
   */
  sync(): void {
    if (this.stopped) return

    const online = new Set(
      this.harness
        .list()
        .filter((connection) => connection.online && connection.harnessReachable !== false)
        .map((connection) => connection.harnessId)
    )

    for (const [harnessID, stream] of this.streams) {
      if (online.has(harnessID)) continue
      this.streams.delete(harnessID)
      stream.controller?.abort()
    }

    for (const harnessID of online) {
      if (this.streams.has(harnessID)) continue
      const client: HarnessRequest = {
        request: (input, signal) => this.harness.requestFor(harnessID, input, signal),
      }
      const stream: HarnessStream = { harnessID, client, controller: null }
      this.streams.set(harnessID, stream)
      void this.run(stream)
    }
  }

  private async run(stream: HarnessStream): Promise<void> {
    let retry = 0
    const current = () => this.streams.get(stream.harnessID) === stream

    while (!this.stopped && current()) {
      const controller = new AbortController()
      stream.controller = controller
      const startedAt = Date.now()
      let firstDataAt: number | undefined
      let lastActivity = Date.now()
      const watchdog = setInterval(() => {
        if (Date.now() - lastActivity > STALL_MS) controller.abort()
      }, WATCHDOG_MS)
      watchdog.unref()

      try {
        const body = await openEventStream(stream.client, controller.signal)
        this.onOpen?.(stream.harnessID)

        for await (const event of parseSse(body, () => {
          lastActivity = Date.now()
        })) {
          lastActivity = Date.now()
          if (firstDataAt === undefined) {
            firstDataAt = Date.now()
            if (this.degraded.delete(stream.harnessID)) {
              this.log?.(`harness event stream recovered (${stream.harnessID})`)
            }
          }
          const frame = { harnessID: stream.harnessID, event: event as ClaraEvent }
          if (this.intercept?.(frame)) continue
          this.dispatch(frame.harnessID, frame.event)
        }
      } catch {
        // A down harness fails here repeatedly. Do not log every retry; probe
        // reachability once so the operator gets one clear transition message.
        if (!this.stopped && current()) {
          this.degraded.add(stream.harnessID)
          const probe = this.harness.probeHarnessReachability
          if (typeof probe === 'function') {
            void Promise.resolve(probe.call(this.harness, stream.harnessID)).catch(() => undefined)
          }
        }
      } finally {
        clearInterval(watchdog)
        if (stream.controller === controller) stream.controller = null
      }

      if (this.stopped || !current()) break
      // A response head is not proof of health: an upstream that answers and
      // then fails immediately must keep backing off. Reset only after the
      // stream survives the stability window with real data.
      const aliveFor = Date.now() - startedAt
      const stable =
        aliveFor >= STABLE_MS ||
        (firstDataAt !== undefined && Date.now() - firstDataAt >= STABLE_MS)
      if (stable) retry = 0
      retry += 1
      await sleep(backoff(retry))
    }
  }

  private dispatch(harnessID: string, event: ClaraEvent): void {
    for (const listener of this.listeners) {
      try {
        listener({ harnessID, event })
      } catch (cause) {
        this.log?.('harness event listener failed', cause)
      }
    }
  }
}

function backoff(attempt: number): number {
  const base = Math.min(1_000 * 2 ** Math.min(attempt, 5), MAX_BACKOFF_MS)
  return Math.round(base * (0.8 + Math.random() * 0.4))
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    timer.unref()
  })
}
