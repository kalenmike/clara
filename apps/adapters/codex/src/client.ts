import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { AdapterError } from '@clara/adapter-runtime'

type RequestID = string | number
type Message = {
  id?: RequestID
  method?: string
  params?: unknown
  result?: unknown
  error?: { code: number; message: string }
}
type Pending = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timeout: NodeJS.Timeout
}

export class AppServer {
  private child?: ChildProcessWithoutNullStreams
  private ready?: Promise<void>
  private nextID = 0
  private readonly pending = new Map<number, Pending>()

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

  close(): void {
    this.child?.kill()
  }

  private async start(): Promise<void> {
    const child = spawn(this.binary, ['app-server'], { windowsHide: true })
    this.child = child
    // Codex can log protocol results and local paths to stderr.
    child.stderr.resume()
    const lines = createInterface({ input: child.stdout })
    const disconnect = () => {
      if (this.child !== child) return
      delete this.child
      delete this.ready
      lines.close()
      for (const request of this.pending.values()) {
        clearTimeout(request.timeout)
        request.reject(new AdapterError(503, 'codex_offline', 'Codex App Server disconnected'))
      }
      this.pending.clear()
      this.onExit()
    }
    child.once('error', disconnect)
    child.once('exit', disconnect)
    child.stdin.on('error', () => {
      disconnect()
      child.kill()
    })
    lines.on('line', (line) => this.receive(line))
    try {
      await this.call('initialize', {
        clientInfo: { name: 'clara', title: 'Clara', version: this.version },
        capabilities: { experimentalApi: true },
      })
      this.send({ method: 'initialized' })
    } catch (error) {
      disconnect()
      child.kill()
      throw error
    }
  }

  private call(method: string, params: object, timeoutMs = 25_000): Promise<unknown> {
    if (!this.child) {
      throw new AdapterError(503, 'codex_offline', 'Codex App Server is offline')
    }
    const id = ++this.nextID
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id)
        reject(new AdapterError(504, 'codex_timeout', `Codex timed out on ${method}`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timeout })
      this.send({ id, method, params })
    })
  }

  private send(message: Message): void {
    this.child?.stdin.write(`${JSON.stringify(message)}\n`)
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
    const request = this.pending.get(message.id)
    if (!request) return
    this.pending.delete(message.id)
    clearTimeout(request.timeout)
    if (message.error) {
      request.reject(new AdapterError(400, 'codex_error', message.error.message))
    } else {
      request.resolve(message.result)
    }
  }
}
