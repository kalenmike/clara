import type { ClaraEvent } from '@clara/api-contract'
import { openEventStream } from '../push/harness.ts'
import { parseSse } from '../push/sse.ts'
import type { HarnessManager } from './manager.ts'
import type { HarnessRequest } from './types.ts'

const STALL_MS = 45_000
const WATCHDOG_MS = 5_000
const MAX_BACKOFF_MS = 30_000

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
  private readonly log?: (message: string, detail?: unknown) => void
  private readonly listeners = new Set<HarnessEventListener>()
  private readonly streams = new Map<string, HarnessStream>()
  private stopped = true

  constructor(options: HarnessEventHubOptions) {
    this.harness = options.harness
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
  }

  /**
   * Reconcile the supervised streams with the harnesses that are online right
   * now. Pairing, forgetting, or an adapter reconnect only touches the stream
   * for the harness that changed.
   */
  sync(): void {
    if (this.stopped) return

    const online = new Set(
      this.harness
        .list()
        .filter((connection) => connection.online)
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
      let lastActivity = Date.now()
      const watchdog = setInterval(() => {
        if (Date.now() - lastActivity > STALL_MS) controller.abort()
      }, WATCHDOG_MS)
      watchdog.unref()

      try {
        const body = await openEventStream(stream.client, controller.signal)
        retry = 0
        this.log?.(`harness event stream connected (${stream.harnessID})`)

        for await (const event of parseSse(body, () => {
          lastActivity = Date.now()
        })) {
          lastActivity = Date.now()
          this.dispatch(stream.harnessID, event as ClaraEvent)
        }
      } catch (cause) {
        if (!this.stopped && current()) {
          this.log?.(`harness event stream disconnected (${stream.harnessID})`, cause)
        }
      } finally {
        clearInterval(watchdog)
        if (stream.controller === controller) stream.controller = null
      }

      if (this.stopped || !current()) break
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
