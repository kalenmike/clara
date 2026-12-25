import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createLogger } from '@clara/logging'
import {
  isRecord,
  type AcpCommand,
  type AcpConfigOption,
  type AcpSessionInfo,
  type AcpSessionState,
  type AcpUpdate,
} from './types.ts'

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000
const MAX_LINE_BYTES = 64 * 1024 * 1024
const STDERR_TAIL_BYTES = 16 * 1024
const PROTOCOL_VERSION = 1
/** Commands arrive in a notification sent just after the session response. */
const COMMANDS_WAIT_MS = 3_000

export const ACP_NOT_FOUND = -32002
const ACP_AUTH_REQUIRED = -32000
const ACP_METHOD_NOT_FOUND = -32601

export type AcpRequestID = string | number

export type AcpServerRequest = {
  id: AcpRequestID
  method: string
  params: Record<string, unknown>
}

export class AcpError extends Error {
  readonly code?: number

  constructor(message: string, code?: number) {
    super(message)
    this.name = 'AcpError'
    if (code !== undefined) this.code = code
  }

  get authRequired(): boolean {
    return this.code === ACP_AUTH_REQUIRED || /authentication required/i.test(this.message)
  }
}

type Pending = {
  resolve: (value: unknown) => void
  reject: (cause: unknown) => void
  timer?: NodeJS.Timeout
}

export type AcpClientOptions = {
  binary: string
  cwd: string
  env: NodeJS.ProcessEnv
}

/** One `agy acp` child: newline-delimited JSON-RPC in both directions. */
export class AcpClient {
  private readonly child: ChildProcessWithoutNullStreams
  private readonly pending = new Map<AcpRequestID, Pending>()
  private readonly updateListeners = new Set<(sessionID: string, update: AcpUpdate) => void>()
  private readonly exitListeners = new Set<() => void>()
  private readonly commands = new Map<string, AcpCommand[]>()
  private requestHandler?: (request: AcpServerRequest) => void
  private buffer = ''
  private counter = 0
  private stderr = ''
  private exited = false
  private closing = false
  private version?: string

  private constructor(child: ChildProcessWithoutNullStreams) {
    const logger = createLogger('adapter')
    this.child = child
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => this.receive(chunk))
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-STDERR_TAIL_BYTES)
      logger.debug(chunk.trimEnd())
    })
    // A write after the child exits surfaces here; `exit` reports the failure.
    child.stdin.on('error', () => {})
    child.on('error', (cause) => this.failAll(cause))
    child.on('exit', (code, signal) => {
      this.exited = true
      const tail = this.stderr.trim()
      const reason =
        code !== null ? `exited with code ${code}` : `exited on ${signal ?? 'a signal'}`
      this.failAll(new AcpError(`Antigravity ${reason}${tail ? `: ${tail}` : ''}`))
      for (const listener of this.exitListeners) listener()
    })
  }

  /** Spawn the server and complete the protocol handshake. */
  static async start(options: AcpClientOptions): Promise<AcpClient> {
    const child = spawn(options.binary, ['acp'], {
      cwd: options.cwd,
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const client = new AcpClient(child)
    try {
      const result = await client.request<{
        protocolVersion?: number
        agentInfo?: { version?: string }
      }>('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
          elicitation: { form: {} },
        },
        clientInfo: { name: 'clara', version: '1' },
      })
      if (result.protocolVersion !== PROTOCOL_VERSION) {
        throw new AcpError(
          `Antigravity speaks ACP version ${String(result.protocolVersion)}; Clara needs ${PROTOCOL_VERSION}`
        )
      }
      if (result.agentInfo?.version) client.version = result.agentInfo.version
      return client
    } catch (cause) {
      await client.close(1_000)
      throw cause
    }
  }

  get alive(): boolean {
    return !this.exited && !this.closing
  }

  get agentVersion(): string | undefined {
    return this.version
  }

  onUpdate(listener: (sessionID: string, update: AcpUpdate) => void): () => void {
    this.updateListeners.add(listener)
    return () => this.updateListeners.delete(listener)
  }

  onRequest(handler: (request: AcpServerRequest) => void): void {
    this.requestHandler = handler
  }

  onExit(listener: () => void): void {
    this.exitListeners.add(listener)
  }

  /** Send a request. A `timeoutMs` of 0 waits until the server answers. */
  request<T = unknown>(
    method: string,
    params: Record<string, unknown>,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
  ): Promise<T> {
    if (!this.alive) return Promise.reject(new AcpError('Antigravity is not running'))
    const id = ++this.counter
    return new Promise<T>((resolve, reject) => {
      const entry: Pending = { resolve: (value) => resolve(value as T), reject }
      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          this.pending.delete(id)
          reject(new AcpError(`Antigravity did not answer ${method} within ${timeoutMs}ms`))
        }, timeoutMs)
        entry.timer.unref?.()
      }
      this.pending.set(id, entry)
      this.send({ jsonrpc: '2.0', id, method, params })
    })
  }

  notify(method: string, params: Record<string, unknown>): void {
    this.send({ jsonrpc: '2.0', method, params })
  }

  respond(id: AcpRequestID, result: unknown): void {
    this.send({ jsonrpc: '2.0', id, result })
  }

  newSession(cwd: string): Promise<AcpSessionState> {
    return this.request('session/new', { cwd, mcpServers: [] })
  }

  /** Load a session and collect the history it replays before answering. */
  async loadSession(
    sessionId: string,
    cwd: string
  ): Promise<{ state: AcpSessionState; updates: AcpUpdate[] }> {
    const updates: AcpUpdate[] = []
    this.commands.delete(sessionId)
    const stop = this.onUpdate((id, update) => {
      if (id === sessionId) updates.push(update)
    })
    try {
      const state = await this.request<AcpSessionState>(
        'session/load',
        { sessionId, cwd, mcpServers: [] },
        5 * 60_000
      )
      return { state: { ...state, sessionId }, updates }
    } finally {
      stop()
    }
  }

  async listSessions(): Promise<AcpSessionInfo[]> {
    const sessions: AcpSessionInfo[] = []
    let cursor: string | undefined
    do {
      const page = await this.request<{ sessions?: AcpSessionInfo[]; nextCursor?: string }>(
        'session/list',
        cursor ? { cursor } : {}
      )
      sessions.push(...(page.sessions ?? []))
      cursor = page.nextCursor && page.nextCursor !== cursor ? page.nextCursor : undefined
    } while (cursor)
    return sessions
  }

  async setOption(
    sessionId: string,
    configId: string,
    value: string
  ): Promise<AcpConfigOption[] | undefined> {
    const result = await this.request<{ configOptions?: AcpConfigOption[] }>(
      'session/set_config_option',
      { sessionId, configId, value }
    )
    return result.configOptions
  }

  /**
   * The slash commands of a session. They arrive in a notification that may
   * come before or shortly after the response that opened the session.
   */
  async sessionCommands(sessionID: string): Promise<AcpCommand[]> {
    const deadline = Date.now() + COMMANDS_WAIT_MS
    while (this.alive && !this.commands.has(sessionID) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    return this.commands.get(sessionID) ?? []
  }

  async close(graceMs = 5_000): Promise<void> {
    if (this.exited) return
    this.closing = true
    // Closing stdin lets Antigravity finish saving the conversation.
    this.child.stdin.end()
    if (await waitForExit(this.child, graceMs)) return
    this.child.kill('SIGTERM')
    if (await waitForExit(this.child, 2_000)) return
    this.child.kill('SIGKILL')
    await waitForExit(this.child, 1_000)
  }

  private send(record: Record<string, unknown>): void {
    if (this.exited || this.child.stdin.writableEnded) return
    this.child.stdin.write(`${JSON.stringify(record)}\n`)
  }

  private receive(chunk: string): void {
    // Never use readline: it also splits on U+2028 and U+2029.
    this.buffer += chunk
    for (;;) {
      const newline = this.buffer.indexOf('\n')
      if (newline < 0) break
      const line = this.buffer.slice(0, newline).trim()
      this.buffer = this.buffer.slice(newline + 1)
      if (line) this.consume(line)
    }
    if (this.buffer.length > MAX_LINE_BYTES) {
      this.buffer = ''
      this.failAll(new AcpError('Antigravity wrote a message larger than the adapter limit'))
    }
  }

  private consume(line: string): void {
    let message: unknown
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (!isRecord(message)) return
    const id = message.id
    const hasID = typeof id === 'string' || typeof id === 'number'
    if (typeof message.method === 'string') {
      const params = isRecord(message.params) ? message.params : {}
      if (hasID) this.serve({ id, method: message.method, params })
      else if (message.method === 'session/update') this.update(params)
      return
    }
    if (!hasID) return
    const pending = this.pending.get(id)
    if (!pending) return
    this.pending.delete(id)
    clearTimeout(pending.timer)
    if (isRecord(message.error)) {
      const { message: text, code } = message.error
      pending.reject(
        new AcpError(
          typeof text === 'string' ? text : 'Antigravity rejected the request',
          typeof code === 'number' ? code : undefined
        )
      )
      return
    }
    pending.resolve(message.result ?? {})
  }

  private serve(request: AcpServerRequest): void {
    if (
      this.requestHandler &&
      (request.method === 'session/request_permission' || request.method === 'elicitation/create')
    ) {
      this.requestHandler(request)
      return
    }
    this.send({
      jsonrpc: '2.0',
      id: request.id,
      error: { code: ACP_METHOD_NOT_FOUND, message: `Clara does not support ${request.method}` },
    })
  }

  private update(params: Record<string, unknown>): void {
    const { sessionId, update } = params
    if (typeof sessionId !== 'string' || !isRecord(update)) return
    if (typeof update.sessionUpdate !== 'string') return
    const typed = update as AcpUpdate
    if (typed.sessionUpdate === 'available_commands_update') {
      this.commands.set(sessionId, typed.availableCommands ?? [])
    }
    for (const listener of this.updateListeners) listener(sessionId, typed)
  }

  private failAll(cause: unknown): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(cause)
    }
    this.pending.clear()
  }
}

function waitForExit(child: ChildProcessWithoutNullStreams, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) {
    return Promise.resolve(true)
  }
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer)
      resolve(true)
    }
    const timer = setTimeout(() => {
      child.off('exit', onExit)
      resolve(false)
    }, timeoutMs)
    child.once('exit', onExit)
  })
}
