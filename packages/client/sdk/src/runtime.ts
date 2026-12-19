import type { PairingPayload } from '@clara/shared-types'
import type { ClaraClient, ClientControl } from './client.ts'
import {
  ClaraConnectionManager,
  type ClaraConnectionManagerOptions,
  type ClaraConnectionSnapshot,
} from './connection.ts'
import { ClaraNotConnectedError } from './errors.ts'
import { pairingInputError, parseClaraPairing } from './pairing.ts'

export type ClaraRuntimeOptions = ClaraConnectionManagerOptions & {
  /** Pair a new device instead of booting from storage. */
  pairing?: string | PairingPayload
}

function parsePairing(value: string | PairingPayload): PairingPayload {
  if (typeof value !== 'string') return value
  const parsed = parseClaraPairing(value)
  if (!parsed) throw new Error(pairingInputError(value))
  return parsed
}

export class ClaraRuntime {
  readonly manager: ClaraConnectionManager

  readonly connection = {
    status: () => this.manager.getSnapshot().status,
    relayStatus: () => this.manager.getSnapshot().relayStatus,
    snapshot: () => this.manager.getSnapshot(),
    subscribe: (listener: () => void) => this.manager.subscribe(listener),
    reconnect: () => this.manager.reconnect(),
    disconnect: () => this.manager.disconnect(),
  }

  constructor(options: ClaraRuntimeOptions) {
    this.manager = new ClaraConnectionManager(options)
  }

  get client(): ClaraClient {
    const client = this.manager.getSnapshot().client
    if (!client) throw new ClaraNotConnectedError()
    return client
  }

  get spaces() {
    return this.client.space
  }

  get threads() {
    return this.client.thread
  }

  get harnesses() {
    return this.client.harness
  }

  get history() {
    return this.client.history
  }

  get events() {
    return this.client.event
  }

  get control(): ClientControl {
    const control = this.manager.getSnapshot().control
    if (!control) throw new ClaraNotConnectedError()
    return control
  }

  get snapshot(): ClaraConnectionSnapshot {
    return this.manager.getSnapshot()
  }

  boot(): Promise<boolean> {
    return this.manager.boot()
  }

  connect(pairing: string | PairingPayload): Promise<boolean> {
    return this.manager.connectPairing(parsePairing(pairing))
  }

  close(): void {
    this.manager.close()
  }
}

export function createClaraRuntime(options: ClaraRuntimeOptions): ClaraRuntime {
  return new ClaraRuntime(options)
}

/** Create a runtime, connect once, and return the ready facade. */
export async function connectClara(options: ClaraRuntimeOptions): Promise<ClaraRuntime> {
  const runtime = new ClaraRuntime(options)
  const connected = options.pairing ? await runtime.connect(options.pairing) : await runtime.boot()
  if (!connected) {
    const snapshot = runtime.snapshot
    runtime.close()
    throw new Error(snapshot.error ?? 'Could not connect to the Clara hub.')
  }
  return runtime
}
