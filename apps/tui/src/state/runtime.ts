import {
  aggregateStreamState,
  chatStore,
  onlineHarnessIDs,
  superviseHarnessStream,
  type ClaraClient,
  type ClaraConnectionSnapshot,
  type ClaraEvent,
  type ClaraHarnessConnection,
  type ClaraRuntime,
  type HarnessStreamHandle,
  type StreamState,
} from '@clara/sdk'
import { connectClara, createFileDeviceStore } from '@clara/sdk/node'

export class NoPairedDeviceError extends Error {
  constructor() {
    super('No paired device was found.')
    this.name = 'NoPairedDeviceError'
  }
}

export type TuiRuntimeOptions = {
  pair?: string
  store?: string
  ws?: string
  onEvent: (event: ClaraEvent) => void
  onConnection: (snapshot: ClaraConnectionSnapshot) => void
  onStreamState: (state: StreamState) => void
  onError: (message: string) => void
  onRecovered: (downForMs: number) => void
}

/**
 * Owns one Clara connection and one supervised event stream per online
 * harness, or one hub-wide public stream while every harness is offline. Every
 * event still feeds the shared chat store, so opening a thread later shows
 * what happened while it was in the background.
 */
export class TuiRuntime {
  readonly #options: TuiRuntimeOptions
  #runtime: ClaraRuntime | null = null
  #unsubscribeConnection: (() => void) | null = null
  #streams = new Map<string, HarnessStreamHandle>()
  #states = new Map<string, StreamState>()
  #harnessKey: string | null = null
  #closed = false

  constructor(options: TuiRuntimeOptions) {
    this.#options = options
  }

  get runtime(): ClaraRuntime {
    if (!this.#runtime) throw new Error('The Clara runtime is not connected.')
    return this.#runtime
  }

  get client(): ClaraClient {
    return this.runtime.client
  }

  get connected(): boolean {
    return this.#runtime !== null
  }

  async start(pairing = this.#options.pair): Promise<void> {
    const storage = createFileDeviceStore({
      path: this.#options.store,
      onWarning: (message) => this.#options.onError(message),
    })

    if (!pairing && !(await hasStoredDevice(storage))) {
      throw new NoPairedDeviceError()
    }

    const runtime = await connectClara({
      pairing,
      storage,
      relayWsUrl: this.#options.ws,
    })
    this.#runtime = runtime
    this.#unsubscribeConnection = runtime.connection.subscribe(() => {
      this.#options.onConnection(runtime.snapshot)
    })
    this.#options.onConnection(runtime.snapshot)
  }

  /** Start and stop streams as the hub reports harnesses going online or offline. */
  setHarnesses(harnesses: readonly ClaraHarnessConnection[]): void {
    if (!this.#runtime || this.#closed) return
    const ids = onlineHarnessIDs(harnesses)
    const key = ids.join('\u0000')
    if (key === this.#harnessKey) return
    this.#harnessKey = key

    for (const [harnessID, handle] of this.#streams) {
      if (ids.includes(harnessID)) continue
      handle.stop()
      this.#streams.delete(harnessID)
      this.#states.delete(harnessID)
    }

    for (const harnessID of ids) {
      if (this.#streams.has(harnessID)) continue
      this.#states.set(harnessID, 'connecting')
      this.#streams.set(
        harnessID,
        superviseHarnessStream({
          client: this.#runtime.client,
          harnessID,
          onEvent: (event) => {
            chatStore.dispatch(event)
            this.#options.onEvent(event)
          },
          onState: (state) => {
            this.#states.set(harnessID, state)
            this.#publishState()
          },
          onError: (message) => this.#options.onError(message),
          onRecovered: (downForMs) => {
            chatStore.resetHistories()
            this.#options.onRecovered(downForMs)
          },
        })
      )
    }
    if (ids.length === 0 && !this.#streams.has('__hub__')) {
      const key = '__hub__'
      this.#states.set(key, 'connecting')
      this.#streams.set(
        key,
        superviseHarnessStream({
          client: this.#runtime.client,
          onEvent: (event) => {
            chatStore.dispatch(event)
            this.#options.onEvent(event)
          },
          onState: (state) => {
            this.#states.set(key, state)
            this.#publishState()
          },
          onError: (message) => this.#options.onError(message),
          onRecovered: (downForMs) => {
            chatStore.resetHistories()
            this.#options.onRecovered(downForMs)
          },
        })
      )
    }
    this.#publishState()
  }

  stop(): void {
    if (this.#closed) return
    this.#closed = true
    for (const handle of this.#streams.values()) handle.stop()
    this.#streams.clear()
    this.#unsubscribeConnection?.()
    this.#unsubscribeConnection = null
    this.#runtime?.close()
    this.#runtime = null
  }

  #publishState(): void {
    this.#options.onStreamState(aggregateStreamState([...this.#states.values()]))
  }
}

async function hasStoredDevice(
  storage: ReturnType<typeof createFileDeviceStore>
): Promise<boolean> {
  try {
    return (await storage.load()) !== null
  } catch {
    return false
  }
}
