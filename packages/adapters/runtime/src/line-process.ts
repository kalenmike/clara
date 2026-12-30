import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'

const MAX_LINE_BYTES = 64 * 1024 * 1024
const STDERR_TAIL_BYTES = 16 * 1024
const DEFAULT_GRACE_MS = 3_000
const TERM_GRACE_MS = 2_000
const KILL_GRACE_MS = 1_000

export type LineProcessOptions = {
  binary: string
  args: string[]
  cwd?: string
  env?: NodeJS.ProcessEnv
  /** One non-blank stdout line, without its line ending. */
  onLine(line: string): void
  /** The child exited after it started. Called once. */
  onExit(code: number | null, signal: NodeJS.Signals | null): void
  /** The child failed after it started, or wrote a line over the size limit. */
  onError?(cause: Error): void
  onStderr?(chunk: string): void
}

/**
 * One harness child that speaks newline-delimited JSON over stdio. It owns the
 * parts every such client needs: strict line splitting, writes that cannot
 * crash the adapter, a single exit report, and a shutdown that escalates.
 *
 * stdout is split on `\n` only. Never use readline here: it also splits on
 * U+2028 and U+2029, which are legal inside a JSON string.
 */
export class LineProcess {
  private readonly child: ChildProcessWithoutNullStreams
  private readonly options: LineProcessOptions
  private readonly spawned: Promise<void>
  private readonly exit: Promise<void>
  private buffer = ''
  private stderr = ''
  private gone = false
  private code: number | null = null
  private signal: NodeJS.Signals | null = null
  private shutdown?: Promise<void>

  constructor(options: LineProcessOptions) {
    this.options = options
    const child = spawn(options.binary, options.args, {
      ...(options.cwd ? { cwd: options.cwd } : {}),
      ...(options.env ? { env: options.env } : {}),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = child
    let started = false
    let settleExit: () => void = () => {}
    this.exit = new Promise((resolve) => {
      settleExit = resolve
    })
    this.spawned = new Promise((resolve, reject) => {
      child.once('spawn', () => {
        started = true
        resolve()
      })
      child.on('error', (cause) => {
        if (started) {
          options.onError?.(cause)
          return
        }
        // A child that never started reports no exit.
        this.gone = true
        settleExit()
        reject(cause)
      })
    })
    this.spawned.catch(() => {})

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => this.receive(chunk))
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-STDERR_TAIL_BYTES)
      options.onStderr?.(chunk)
    })
    // A write to a dead or closed pipe surfaces here. Without a listener it
    // would crash the adapter; a child that cannot be written to is stopped.
    child.stdin.on('error', () => {
      if (!this.gone && !this.shutdown) void this.close(0)
    })
    child.once('exit', (code, signal) => {
      this.gone = true
      this.code = code
      this.signal = signal
      settleExit()
      options.onExit(code, signal)
    })
  }

  /** Resolves once the child has started; rejects when it cannot be spawned. */
  ready(): Promise<void> {
    return this.spawned
  }

  get pid(): number | undefined {
    return this.child.pid
  }

  /** The child is running and has not been asked to stop. */
  get alive(): boolean {
    return !this.gone && !this.shutdown
  }

  get stderrTail(): string {
    return this.stderr.trim()
  }

  /** `<name> exited with code 1: <stderr tail>`, for an error message. */
  describe(name: string): string {
    const reason =
      this.code !== null
        ? `exited with code ${this.code}`
        : this.signal
          ? `exited on ${this.signal}`
          : 'is not running'
    const tail = this.stderrTail
    return `${name} ${reason}${tail ? `: ${tail}` : ''}`
  }

  /** Write one JSON line. Returns false, and never throws, when it cannot. */
  write(record: unknown): boolean {
    const { stdin } = this.child
    if (!this.alive || stdin.writableEnded || stdin.destroyed) return false
    try {
      stdin.write(`${JSON.stringify(record)}\n`)
      return true
    } catch {
      return false
    }
  }

  /**
   * Stop the child: close stdin and wait `graceMs` for it to finish on its
   * own, then SIGTERM, then SIGKILL. A grace of 0 signals straight away.
   * Repeated calls share the first shutdown.
   */
  close(graceMs = DEFAULT_GRACE_MS): Promise<void> {
    this.shutdown ??= this.stop(graceMs)
    return this.shutdown
  }

  private async stop(graceMs: number): Promise<void> {
    if (this.gone) return
    try {
      this.child.stdin.end()
    } catch {
      // Already closed.
    }
    if (graceMs > 0 && (await this.exitedWithin(graceMs))) return
    if (this.kill('SIGTERM') && (await this.exitedWithin(TERM_GRACE_MS))) return
    if (this.kill('SIGKILL')) await this.exitedWithin(KILL_GRACE_MS)
  }

  private kill(signal: NodeJS.Signals): boolean {
    if (this.gone) return false
    try {
      this.child.kill(signal)
    } catch {
      // Already gone.
    }
    return true
  }

  private exitedWithin(timeoutMs: number): Promise<boolean> {
    if (this.gone) return Promise.resolve(true)
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs)
      void this.exit.then(() => {
        clearTimeout(timer)
        resolve(true)
      })
    })
  }

  private receive(chunk: string): void {
    this.buffer += chunk
    for (;;) {
      const newline = this.buffer.indexOf('\n')
      if (newline < 0) break
      const line = this.buffer.slice(0, newline).replace(/\r$/, '')
      this.buffer = this.buffer.slice(newline + 1)
      if (!line.trim()) continue
      try {
        this.options.onLine(line)
      } catch {
        // A handler failure must not stop the stream.
      }
    }
    if (this.buffer.length > MAX_LINE_BYTES) {
      this.buffer = ''
      this.options.onError?.(new Error('The harness wrote a line larger than the adapter limit'))
    }
  }
}
