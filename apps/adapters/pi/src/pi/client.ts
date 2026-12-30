import { LineProcess, PendingRequests } from '@clara/adapter-runtime'
import { createLogger } from '@clara/logging'
import type { PiThinkingLevel, PiTrust } from '../config.ts'

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000

export type PiRpcRecord = Record<string, unknown> & { type: string }

export type PiRpcResponse = PiRpcRecord & {
  type: 'response'
  id?: string
  command?: string
  success?: boolean
  data?: unknown
  error?: string
}

export type PiUiRequest = PiRpcRecord & {
  type: 'extension_ui_request'
  id: string
  method: string
}

export type PiModel = {
  id: string
  name: string
  provider: string
  api?: string
  baseUrl?: string
  reasoning?: boolean
  input?: string[]
  contextWindow?: number
  maxTokens?: number
  cost?: {
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
  }
}

export type PiState = {
  model?: PiModel
  thinkingLevel?: string
  isStreaming?: boolean
  isCompacting?: boolean
  sessionFile?: string
  sessionId?: string
  sessionName?: string
  messageCount?: number
}

export type PiRpcOptions = {
  binary: string
  cwd: string
  env: NodeJS.ProcessEnv
  sessionFile?: string
  sessionId?: string
  name?: string
  noSession?: boolean
  model?: string
  thinkingLevel?: PiThinkingLevel
  trust?: PiTrust
  requestTimeoutMs?: number
}

export class PiRpcError extends Error {
  readonly command?: string
  readonly data?: unknown

  constructor(message: string, options: { command?: string; data?: unknown } = {}) {
    super(message)
    this.name = 'PiRpcError'
    if (options.command !== undefined) this.command = options.command
    if (options.data !== undefined) this.data = options.data
  }
}

/**
 * One long-lived `pi --mode rpc` child, speaking strict JSONL over stdio.
 */
export class PiRpcClient {
  private readonly process: LineProcess
  private readonly requestTimeoutMs: number
  private readonly pending = new PendingRequests<string>()
  private readonly eventListeners = new Set<(event: PiRpcRecord) => void>()
  private readonly uiListeners = new Set<(request: PiUiRequest) => void>()
  private readonly exitListeners = new Set<(code: number | null, signal: string | null) => void>()
  private counter = 0

  private constructor(options: PiRpcOptions) {
    const logger = createLogger('adapter')
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    this.process = new LineProcess({
      binary: options.binary,
      args: rpcArgs(options),
      cwd: options.cwd,
      env: options.env,
      onLine: (line) => this.consume(line),
      onStderr: (chunk) => logger.debug(chunk.trimEnd()),
      onError: (cause) => this.pending.failAll(cause),
      onExit: (code, signal) => {
        this.pending.failAll(new PiRpcError(this.process.describe('Pi')))
        for (const listener of this.exitListeners) {
          try {
            listener(code, signal)
          } catch {
            // Listener failures must not hide the exit.
          }
        }
      },
    })
  }

  static async start(options: PiRpcOptions): Promise<PiRpcClient> {
    const client = new PiRpcClient(options)
    await client.process.ready()
    return client
  }

  get pid(): number | undefined {
    return this.process.pid
  }

  get alive(): boolean {
    return this.process.alive
  }

  get stderrTail(): string {
    return this.process.stderrTail
  }

  onEvent(listener: (event: PiRpcRecord) => void): () => void {
    this.eventListeners.add(listener)
    return () => this.eventListeners.delete(listener)
  }

  onUiRequest(listener: (request: PiUiRequest) => void): () => void {
    this.uiListeners.add(listener)
    return () => this.uiListeners.delete(listener)
  }

  onExit(listener: (code: number | null, signal: string | null) => void): () => void {
    this.exitListeners.add(listener)
    return () => this.exitListeners.delete(listener)
  }

  request<T = unknown>(
    command: Record<string, unknown>,
    timeoutMs = this.requestTimeoutMs
  ): Promise<T> {
    if (!this.alive) return Promise.reject(new PiRpcError(this.process.describe('Pi')))
    const id = `clara-${++this.counter}`
    const name = typeof command.type === 'string' ? command.type : 'command'
    const answer = this.pending.add<T>(id, {
      label: name,
      timeoutMs,
      timeout: () => new PiRpcError(`Pi did not answer ${name} within ${timeoutMs}ms`),
    })
    if (!this.process.write({ ...command, id })) {
      this.pending.take(id)?.reject(new PiRpcError(this.process.describe('Pi')))
    }
    return answer
  }

  /** Respond to an `extension_ui_request` dialog. */
  respond(record: Record<string, unknown>): void {
    this.process.write({ type: 'extension_ui_response', ...record })
  }

  /** Closing stdin lets Pi finish on its own before it is signalled. */
  async close(graceMs = 3_000): Promise<void> {
    this.pending.failAll(new PiRpcError('The Pi process is closing'))
    await this.process.close(graceMs)
  }

  private consume(line: string): void {
    let record: PiRpcRecord
    try {
      const parsed: unknown = JSON.parse(line)
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        typeof (parsed as { type?: unknown }).type !== 'string'
      ) {
        return
      }
      record = parsed as PiRpcRecord
    } catch {
      return
    }
    if (record.type === 'response') {
      this.settle(record as PiRpcResponse)
      return
    }
    if (record.type === 'extension_ui_request') {
      for (const listener of this.uiListeners) {
        try {
          listener(record as PiUiRequest)
        } catch {
          // A UI handler failure must not stop the stream.
        }
      }
      return
    }
    for (const listener of this.eventListeners) {
      try {
        listener(record)
      } catch {
        // A stream handler failure must not stop the process.
      }
    }
  }

  private settle(response: PiRpcResponse): void {
    const id =
      typeof response.id === 'string'
        ? response.id
        : response.command !== undefined
          ? this.pending.findByLabel(response.command)
          : undefined
    const pending = id ? this.pending.take(id) : undefined
    if (!pending) return
    if (response.success === false) {
      pending.reject(
        new PiRpcError(response.error ?? `Pi rejected ${response.command ?? pending.label}`, {
          ...(response.command ? { command: response.command } : {}),
          ...(response.data !== undefined ? { data: response.data } : {}),
        })
      )
      return
    }
    pending.resolve(response.data)
  }
}

function rpcArgs(options: PiRpcOptions): string[] {
  const args = ['--mode', 'rpc']
  if (options.noSession) args.push('--no-session')
  else if (options.sessionFile) args.push('--session', options.sessionFile)
  else if (options.sessionId) args.push('--session-id', options.sessionId)
  if (options.name && !options.sessionFile) args.push('--name', options.name)
  if (options.model) args.push('--model', options.model)
  if (options.thinkingLevel) args.push('--thinking', options.thinkingLevel)
  if (options.trust === 'always') args.push('--approve')
  if (options.trust === 'never') args.push('--no-approve')
  return args
}

/** Start a throwaway RPC process, ask for state, and shut it down. */
export async function probePiRpc(
  binary: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  options: { trust?: PiTrust; model?: string; thinkingLevel?: PiThinkingLevel } = {}
): Promise<PiState> {
  const client = await PiRpcClient.start({
    binary,
    cwd,
    env,
    noSession: true,
    requestTimeoutMs: 30_000,
    ...(options.trust ? { trust: options.trust } : {}),
    ...(options.model ? { model: options.model } : {}),
    ...(options.thinkingLevel ? { thinkingLevel: options.thinkingLevel } : {}),
  })
  try {
    return await client.request<PiState>({ type: 'get_state' }, 15_000)
  } finally {
    await client.close(2_000)
  }
}
