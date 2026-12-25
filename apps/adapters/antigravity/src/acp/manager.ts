import { statSync } from 'node:fs'
import { AdapterError, THREAD_ID_ENV } from '@clara/adapter-runtime'
import type { AntigravityConfig } from '../config.ts'
import { agyEnv } from '../discover.ts'
import { modelRef, optionValue } from '../models.ts'
import type { ThreadRecord } from '../store.ts'
import { AcpClient, type AcpServerRequest } from './client.ts'
import { Transcript } from './transcript.ts'
import type { AcpConfigOption, AcpUpdate } from './types.ts'

const EVICTION_INTERVAL_MS = 30_000

export type SessionTarget = {
  id: string
  cwd: string
  updated: number
  record?: ThreadRecord
}

export type SessionHandle = {
  threadID: string
  cwd: string
  client: AcpClient
  transcript: Transcript
  options: AcpConfigOption[]
  busy: boolean
  lastUsedAt: number
  /** The conversation's change time after its last run here, once known. */
  stamp?: number
}

type ManagerOptions = {
  config: AntigravityConfig
  binary: string
  onUpdate(handle: SessionHandle, update: AcpUpdate): void
  onRequest(handle: SessionHandle, request: AcpServerRequest): void
  onExit(handle: SessionHandle): void
}

/**
 * Owns one `agy acp` child per open thread. Commands the agent runs inherit the
 * process environment, so a separate process is what gives each thread its own
 * `CLARA_THREAD_ID`.
 */
export class SessionManager {
  private readonly options: ManagerOptions
  private readonly handles = new Map<string, SessionHandle>()
  private readonly opening = new Map<string, Promise<SessionHandle>>()
  private readonly eviction: NodeJS.Timeout
  private closed = false

  constructor(options: ManagerOptions) {
    this.options = options
    this.eviction = setInterval(() => this.evict(), EVICTION_INTERVAL_MS)
    this.eviction.unref?.()
  }

  get(threadID: string): SessionHandle | undefined {
    const handle = this.handles.get(threadID)
    return handle?.client.alive ? handle : undefined
  }

  open(target: SessionTarget): Promise<SessionHandle> {
    const existing = this.get(target.id)
    if (existing) {
      existing.lastUsedAt = Date.now()
      return Promise.resolve(existing)
    }
    const pending = this.opening.get(target.id)
    if (pending) return pending
    const promise = this.start(target).finally(() => this.opening.delete(target.id))
    this.opening.set(target.id, promise)
    return promise
  }

  async dispose(threadID: string): Promise<void> {
    await this.opening.get(threadID)?.catch(() => {})
    const handle = this.handles.get(threadID)
    this.handles.delete(threadID)
    await handle?.client.close()
  }

  async close(): Promise<void> {
    this.closed = true
    clearInterval(this.eviction)
    await Promise.all(
      [...this.handles.keys(), ...this.opening.keys()].map((threadID) => this.dispose(threadID))
    )
  }

  private async start(target: SessionTarget): Promise<SessionHandle> {
    if (this.closed) throw new AdapterError(503, 'harness_offline', 'The adapter is shutting down')
    const { id: threadID, cwd, record } = target
    if (!isDirectory(cwd)) {
      throw new AdapterError(
        409,
        'location_missing',
        `The thread's directory ${cwd} does not exist on the harness machine`
      )
    }
    const client = await AcpClient.start({
      binary: this.options.binary,
      cwd,
      env: { ...agyEnv(), [THREAD_ID_ENV]: threadID },
    })
    let handle: SessionHandle
    try {
      const { state, updates } = await client.loadSession(threadID, cwd)
      const model = modelRef(record?.model ?? optionValue(state, 'model') ?? 'unknown')
      handle = {
        threadID,
        cwd,
        client,
        transcript: Transcript.replay(updates, model, record, target.updated),
        options: state.configOptions ?? [],
        busy: false,
        lastUsedAt: Date.now(),
      }
    } catch (cause) {
      await client.close(1_000)
      throw cause
    }
    client.onUpdate((sessionID, update) => {
      if (sessionID === threadID) this.options.onUpdate(handle, update)
    })
    client.onRequest((request) => this.options.onRequest(handle, request))
    client.onExit(() => {
      if (this.handles.get(threadID) === handle) this.handles.delete(threadID)
      this.options.onExit(handle)
    })
    this.handles.set(threadID, handle)
    this.enforceLimit(threadID)
    return handle
  }

  private enforceLimit(keep: string): void {
    const max = Math.max(1, this.options.config.maxProcesses ?? 3)
    const idle = [...this.handles.values()]
      .filter((handle) => !handle.busy && handle.threadID !== keep)
      .sort((a, b) => a.lastUsedAt - b.lastUsedAt)
    for (const handle of idle.slice(0, Math.max(0, this.handles.size - max))) {
      void this.dispose(handle.threadID)
    }
  }

  private evict(): void {
    const cutoff = Date.now() - Math.max(1, this.options.config.idleTimeoutMinutes ?? 15) * 60_000
    for (const handle of this.handles.values()) {
      if (!handle.busy && handle.lastUsedAt < cutoff) void this.dispose(handle.threadID)
    }
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}
