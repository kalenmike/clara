import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { OpenCodeGateway } from './opencode.ts'

const DEFAULT_STARTUP_TIMEOUT_MS = 15_000
const DEFAULT_STOP_TIMEOUT_MS = 3_000
/** Wait briefly after the listen line so the password line on stdout is parsed. */
const PASSWORD_SETTLE_MS = 75
const POLL_INTERVAL_MS = 100
const STDERR_TAIL_LINES = 20

type SpawnFn = typeof spawn

export type ManagedServerOptions = {
  binary: string
  env?: NodeJS.ProcessEnv
  fetch?: typeof globalThis.fetch
  spawn?: SpawnFn
  startupTimeoutMs?: number
  stopTimeoutMs?: number
  password?: string
  onExit?: (info: { code: number | null; signal: NodeJS.Signals | null }) => void
}

export type ManagedServerEndpoint = {
  url: string
  pid?: number
  username: string
  password: string
  gateway: OpenCodeGateway
}

/**
 * One private `opencode serve` child on loopback. The child is owned by the
 * adapter process and never touches an independently running OpenCode server.
 */
export class ManagedOpenCodeServer {
  private readonly options: ManagedServerOptions
  private child: ChildProcess | undefined
  private endpoint: ManagedServerEndpoint | undefined
  private starting: Promise<ManagedServerEndpoint> | undefined
  private stopping = false

  constructor(options: ManagedServerOptions) {
    this.options = options
  }

  currentEndpoint(): ManagedServerEndpoint | undefined {
    if (!this.child || this.child.exitCode !== null || !this.endpoint) return undefined
    return this.endpoint
  }

  currentGateway(): OpenCodeGateway | undefined {
    return this.currentEndpoint()?.gateway
  }

  async start(): Promise<ManagedServerEndpoint> {
    if (this.endpoint && this.child && this.child.exitCode === null) return this.endpoint
    if (this.starting) return this.starting
    this.stopping = false
    this.starting = this.spawnServer().finally(() => {
      this.starting = undefined
    })
    return this.starting
  }

  async stop(): Promise<void> {
    this.stopping = true
    const child = this.child
    this.endpoint = undefined
    if (!child || child.exitCode !== null) {
      this.child = undefined
      return
    }
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(killTimer)
        resolve()
      }
      const killTimer = setTimeout(() => {
        if (!settled) child.kill('SIGKILL')
      }, this.options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS)
      killTimer.unref?.()
      child.once('exit', finish)
      try {
        child.kill('SIGTERM')
      } catch {
        finish()
      }
    })
    if (this.child === child) this.child = undefined
  }

  private spawnServer(): Promise<ManagedServerEndpoint> {
    const { binary } = this.options
    const startupTimeoutMs = this.options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS
    const password = this.options.password ?? randomBytes(24).toString('base64url')
    const spawnFn = this.options.spawn ?? spawn
    let child: ChildProcess
    try {
      child = spawnFn(binary, ['serve', '--hostname', '127.0.0.1', '--port', '0'], {
        env: {
          ...process.env,
          ...this.options.env,
          OPENCODE_SERVER_PASSWORD: password,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (cause) {
      return Promise.reject(cause instanceof Error ? cause : new Error(String(cause)))
    }
    this.child = child
    this.endpoint = undefined
    const pid = child.pid

    return new Promise<ManagedServerEndpoint>((resolve, reject) => {
      let settled = false
      let active = false
      let url: string | undefined
      let parsedPassword: string | undefined
      let listenAt: number | undefined
      let readyCheckStarted = false
      const stderrTail: string[] = []

      const cleanup = () => {
        clearTimeout(timeout)
        clearTimeout(settleTimer)
        clearTimeout(retryTimer)
      }

      const fail = (message: string) => {
        if (settled) return
        settled = true
        cleanup()
        child.removeListener('exit', onExit)
        this.endpoint = undefined
        try {
          if (child.exitCode === null) child.kill('SIGKILL')
        } catch {
          // The process may already be gone.
        }
        reject(new Error(message))
      }

      const succeed = (endpoint: ManagedServerEndpoint) => {
        if (settled) return
        settled = true
        active = true
        cleanup()
        this.endpoint = endpoint
        resolve(endpoint)
      }

      const formatTail = () =>
        stderrTail.length > 0 ? `: ${stderrTail.slice(-5).join(' | ')}` : ''

      const tryReady = async () => {
        if (settled || readyCheckStarted || !url) return
        readyCheckStarted = true
        const remaining = Math.max(1, deadline - Date.now())
        const candidatePassword = parsedPassword ?? password
        const gateway = new OpenCodeGateway({
          url,
          username: 'opencode',
          password: candidatePassword,
          mode: 'managed',
          ...(pid !== undefined ? { pid } : {}),
          ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
        })
        const probe = await gateway.probe(Math.min(1_000, remaining))
        if (settled) return
        if (probe.ok) {
          succeed({
            url,
            ...(pid !== undefined ? { pid } : {}),
            username: 'opencode',
            password: candidatePassword,
            gateway,
          })
          return
        }
        if (probe.code === 'auth' && parsedPassword === undefined && Date.now() < deadline) {
          // An older CLI may ignore OPENCODE_SERVER_PASSWORD and print its own
          // password line slightly after the listen line. Keep waiting for it.
          readyCheckStarted = false
          retryTimer = setTimeout(() => void tryReady(), POLL_INTERVAL_MS)
          return
        }
        if (probe.code === 'auth' || probe.code === 'http') {
          fail(
            `OpenCode started at ${url} but health check failed (${probe.code}): ${probe.message ?? ''}`
          )
          return
        }
        if (Date.now() >= deadline) {
          fail(
            `OpenCode did not become ready within ${startupTimeoutMs}ms (${probe.code})${formatTail()}`
          )
          return
        }
        readyCheckStarted = false
        retryTimer = setTimeout(() => void tryReady(), POLL_INTERVAL_MS)
      }

      const deadline = Date.now() + startupTimeoutMs
      let retryTimer: ReturnType<typeof setTimeout> | undefined
      let settleTimer: ReturnType<typeof setTimeout> | undefined

      const onLine = (line: string, stderr: boolean) => {
        const redacted = redactLine(line, password)
        if (stderr) {
          if (redacted.trim()) {
            stderrTail.push(redacted.trim())
            if (stderrTail.length > STDERR_TAIL_LINES) stderrTail.shift()
          }
          return
        }
        const listen = line.match(/(?:opencode\s+)?server listening on\s+(https?:\/\/\S+)/i)
        if (listen?.[1] && !url) {
          url = listen[1].replace(/\/+$/, '')
          listenAt = Date.now()
          clearTimeout(settleTimer)
          settleTimer = setTimeout(() => void tryReady(), PASSWORD_SETTLE_MS)
        }
        const pass = line.match(/(?:^|\s)server password\s+(\S+)/)
        if (pass?.[1]) {
          parsedPassword = pass[1]
          if (listenAt !== undefined && url) {
            clearTimeout(settleTimer)
            settleTimer = setTimeout(() => void tryReady(), PASSWORD_SETTLE_MS)
          }
        }
      }

      const lineReaders = [
        createLineReader(child.stdout, (line) => onLine(line, false)),
        createLineReader(child.stderr, (line) => onLine(line, true)),
      ]

      const timeout = setTimeout(() => {
        fail(`OpenCode did not start within ${startupTimeoutMs}ms${formatTail()}`)
      }, startupTimeoutMs)
      timeout.unref?.()

      const onError = (cause: Error) => {
        if (settled) return
        fail(`Could not start OpenCode at ${binary}: ${cause.message}`)
      }

      const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
        if (!settled) {
          fail(`OpenCode exited before it was ready (${formatExit(code, signal)})${formatTail()}`)
          return
        }
        if (!active) return
        if (this.child === child) this.child = undefined
        this.endpoint = undefined
        if (!this.stopping) {
          this.options.onExit?.({ code, signal })
        }
      }

      child.once('error', onError)
      child.once('exit', onExit)
      child.once('close', () => {
        for (const reader of lineReaders) reader.flush()
      })
    })
  }
}

function createLineReader(
  stream: NodeJS.ReadableStream | null,
  onLine: (line: string) => void
): { flush: () => void } {
  let buffer = ''
  if (!stream) return { flush: () => undefined }
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => {
    buffer += chunk
    let index = buffer.indexOf('\n')
    while (index !== -1) {
      const line = buffer.slice(0, index).replace(/\r$/, '')
      buffer = buffer.slice(index + 1)
      if (line.length > 0) onLine(line)
      index = buffer.indexOf('\n')
    }
  })
  return {
    flush: () => {
      if (!buffer.trim()) return
      const line = buffer.replace(/\r$/, '')
      buffer = ''
      onLine(line)
    },
  }
}

function redactLine(line: string, secret: string): string {
  return line
    .replace(/server password\s+\S+/gi, 'server password <redacted>')
    .split(secret)
    .join('<redacted>')
}

function formatExit(code: number | null, signal: NodeJS.Signals | null): string {
  if (code !== null) return `exit ${code}`
  if (signal) return `signal ${signal}`
  return 'unknown exit'
}
