import { AdapterError, LineProcess, PendingRequests } from '@clara/adapter-runtime'

type RequestID = string | number
type Message = {
  id?: RequestID
  method?: string
  params?: unknown
  result?: unknown
  error?: { code: number; message: string }
}
export class AppServer {
  private process?: LineProcess
  private ready?: Promise<void>
  private nextID = 0
  private readonly pending = new PendingRequests<number>()

  private readonly binary: string
  private readonly version: string
  private readonly onMessage: (message: Message & { method: string }) => void
  private readonly onExit: () => void

  constructor(
    binary: string,
    version: string,
    onMessage: AppServer['onMessage'],
    onExit: AppServer['onExit']
  ) {
    this.binary = binary
    this.version = version
    this.onMessage = onMessage
    this.onExit = onExit
  }

  async request<T>(method: string, params: object = {}, timeoutMs?: number): Promise<T> {
    this.ready ??= this.start()
    await this.ready
    return this.call(method, params, timeoutMs) as Promise<T>
  }

  respond(id: RequestID, result: object): void {
    this.send({ id, result })
  }

  reject(id: RequestID): void {
    this.send({ id, error: { code: -32601, message: 'Unsupported Codex server request' } })
  }

  /** Stop the App Server: SIGTERM, then SIGKILL if it does not exit. */
  close(): void {
    void this.process?.close(0)
  }

  private async start(): Promise<void> {
    const disconnect = () => {
      if (this.process !== child) return
      delete this.process
      delete this.ready
      this.pending.failAll(new AdapterError(503, 'codex_offline', 'Codex App Server disconnected'))
      this.onExit()
    }
    // Codex can log protocol results and local paths to stderr, so it is not logged.
    const child: LineProcess = new LineProcess({
      binary: this.binary,
      args: ['app-server'],
      onLine: (line) => this.receive(line),
      onExit: disconnect,
      onError: () => {
        disconnect()
        void child.close(0)
      },
    })
    this.process = child
    try {
      await child.ready()
      await this.call('initialize', {
        clientInfo: { name: 'clara', title: 'Clara', version: this.version },
        capabilities: { experimentalApi: true },
      })
      this.send({ method: 'initialized' })
    } catch (error) {
      disconnect()
      void child.close(0)
      throw error
    }
  }

  private call(method: string, params: object, timeoutMs = 25_000): Promise<unknown> {
    if (!this.process) {
      throw new AdapterError(503, 'codex_offline', 'Codex App Server is offline')
    }
    const id = ++this.nextID
    const answer = this.pending.add(id, {
      timeoutMs,
      timeout: () => new AdapterError(504, 'codex_timeout', `Codex timed out on ${method}`),
    })
    this.send({ id, method, params })
    return answer
  }

  private send(message: Message): void {
    this.process?.write(message)
  }

  private receive(line: string): void {
    let message: Message
    try {
      message = JSON.parse(line) as Message
    } catch {
      return
    }
    if (!message || typeof message !== 'object') return
    if (typeof message.method === 'string') {
      this.onMessage({ ...message, method: message.method })
      return
    }
    if (typeof message.id !== 'number') return
    const request = this.pending.take(message.id)
    if (!request) return
    if (message.error) {
      request.reject(new AdapterError(400, 'codex_error', message.error.message))
    } else {
      request.resolve(message.result)
    }
  }
}
