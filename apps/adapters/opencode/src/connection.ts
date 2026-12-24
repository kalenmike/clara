import { createLogger, type LogLevel } from '@clara/logging'
import type { OpenCodeConfig } from './config.ts'
import { findOpenCodeBinary } from './discover.ts'
import { AdapterError } from './errors.ts'
import {
  OpenCodeGateway,
  type OpenCodeAccess,
  type OpenCodeBackend,
  type OpenCodeBackendChange,
  type OpenCodeBackendChangeListener,
  type OpenCodeProbe,
} from './opencode.ts'
import { ManagedOpenCodeServer, type ManagedServerEndpoint } from './server.ts'
import { openCodeVersionWarning } from './version.ts'

const logger = createLogger('adapter')
const DEFAULT_RESTART_DELAY_MS = 1_000
const DEFAULT_RESTART_MAX_DELAY_MS = 30_000

type SpawnFn = typeof import('node:child_process').spawn

export type OpenCodeLog = (message: string, level?: LogLevel) => void

export type OpenCodeServiceOptions = {
  fetch?: typeof globalThis.fetch
  env?: NodeJS.ProcessEnv
  spawn?: SpawnFn
  findBinary?: (configured?: string, env?: NodeJS.ProcessEnv) => string | undefined
  log?: OpenCodeLog
  startupTimeoutMs?: number
  stopTimeoutMs?: number
  restartDelayMs?: number
  restartMaxDelayMs?: number
  password?: string
}

type ProbeOptions = { start?: boolean }

/**
 * Owns the adapter's connection to OpenCode: a configured server first, then a
 * sticky fallback to an adapter-managed local `opencode serve` child when that
 * server is unreachable. The fallback stays active until the adapter restarts.
 */
export class OpenCodeService implements OpenCodeAccess {
  private readonly config: OpenCodeConfig
  private readonly options: OpenCodeServiceOptions
  private readonly log: OpenCodeLog
  private readonly primary: OpenCodeGateway | undefined
  private mode: 'configured' | 'managed'
  private binary: string | undefined
  private managedServer: ManagedOpenCodeServer | undefined
  private serverBinary: string | undefined
  private managedStarting: Promise<OpenCodeGateway | undefined> | undefined
  private noBinaryLogged = false
  private readonly warnedVersions = new Set<string>()
  private lastStartFailure: string | undefined
  private restartTimer: ReturnType<typeof setTimeout> | undefined
  private restartAttempts = 0
  private nextStartAt = 0
  private closed = false
  private generation = 0
  private loggedGeneration = 0
  private activeGatewayRef: OpenCodeGateway | undefined
  private lastBackend: OpenCodeBackend | undefined
  private fallbackReason: string | undefined
  private readonly backendListeners = new Set<OpenCodeBackendChangeListener>()

  constructor(config: OpenCodeConfig, options: OpenCodeServiceOptions = {}) {
    this.config = config
    this.options = options
    this.log = options.log ?? ((message, level = 'info') => logger[level](message))
    this.mode = config.url ? 'configured' : 'managed'
    this.primary = config.url
      ? this.makeGateway(config.url, config.username, config.password)
      : undefined
    if (this.primary) {
      this.activeGatewayRef = this.primary
      this.lastBackend = { mode: 'configured', url: this.primaryUrl() }
      this.generation = 1
    }
    this.binary = (options.findBinary ?? findOpenCodeBinary)(config.opencodePath, options.env)
  }

  get client() {
    return this.activeGateway().client
  }

  get activeBackend(): OpenCodeBackend | undefined {
    if (this.mode === 'configured') {
      const url = this.primaryUrl()
      return url ? { mode: 'configured', url } : undefined
    }
    const endpoint = this.managedServer?.currentEndpoint()
    return endpoint ? backendFromEndpoint(endpoint) : undefined
  }

  onBackendChange(listener: OpenCodeBackendChangeListener): () => void {
    this.backendListeners.add(listener)
    return () => {
      this.backendListeners.delete(listener)
    }
  }

  async probe(timeoutMs = 2_000, options: ProbeOptions = {}): Promise<OpenCodeProbe> {
    const started = Date.now()
    const run = options.start !== false
    if (this.mode === 'managed') return this.probeManaged(timeoutMs, started, run)
    const primary = this.primary
    if (!primary) return this.unreachable(started, 'No OpenCode server is configured')
    const result = await primary.probe(timeoutMs)
    if (result.ok) {
      this.logConfiguredBackend(result.version)
      this.warnVersion(result.version)
      return result
    }
    if (!run || (result.code !== 'unreachable' && result.code !== 'timeout')) {
      return result
    }
    const binary = this.binary ?? this.resolveBinary()
    if (!binary) {
      if (!this.noBinaryLogged) {
        this.noBinaryLogged = true
        this.log(
          `OpenCode server ${this.primaryUrl()} is unreachable (${describeProbe(result)}); ` +
            'no OpenCode binary was found for a local fallback.',
          'error'
        )
      }
      return result
    }
    this.fallbackReason = describeProbe(result)
    this.mode = 'managed'
    this.binary = binary
    return this.probeManaged(timeoutMs, started, true)
  }

  async reload(timeoutMs = 5_000): Promise<void> {
    await this.activeGateway().reload(timeoutMs)
  }

  async usageLimits(input: { directory?: string; signal?: AbortSignal }): Promise<unknown> {
    return this.activeGateway().usageLimits(input)
  }

  async close(): Promise<void> {
    this.closed = true
    this.clearRestartTimer()
    this.backendListeners.clear()
    await this.managedServer?.stop().catch(() => undefined)
  }

  private makeGateway(url: string, username?: string, password?: string): OpenCodeGateway {
    return new OpenCodeGateway({
      url,
      username: username || 'opencode',
      ...(password ? { password } : {}),
      ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
    })
  }

  private async probeManaged(
    timeoutMs: number,
    started: number,
    start: boolean
  ): Promise<OpenCodeProbe> {
    const existing = this.managedServer?.currentGateway()
    if (existing) {
      const endpoint = this.managedServer?.currentEndpoint()
      if (endpoint) this.activateGateway(existing, backendFromEndpoint(endpoint))
      const result = await existing.probe(timeoutMs)
      if (result.ok) this.warnVersion(result.version)
      return result
    }
    if (!start) {
      return this.unreachable(
        started,
        this.config.url
          ? `OpenCode server ${this.primaryUrl()} is unreachable and the local fallback is not running.`
          : 'The managed OpenCode server is not running.'
      )
    }
    const gateway = await this.ensureManaged()
    if (!gateway) {
      const message = this.binary
        ? `The local OpenCode server at ${this.binary} is not running.`
        : 'No OpenCode binary was found for the local server.'
      return this.unreachable(started, message)
    }
    const result = await gateway.probe(timeoutMs)
    if (result.ok) this.warnVersion(result.version)
    return result
  }

  private async ensureManaged(): Promise<OpenCodeGateway | undefined> {
    if (this.closed) return undefined
    const existing = this.managedServer?.currentGateway()
    if (existing) return existing
    if (this.managedStarting) return this.managedStarting
    const binary = this.binary ?? this.resolveBinary()
    if (!binary) {
      if (!this.noBinaryLogged) {
        this.noBinaryLogged = true
        this.log(
          'No OpenCode binary was found; install OpenCode or configure --opencode-path for a local server.',
          'error'
        )
      }
      return undefined
    }
    if (Date.now() < this.nextStartAt) return undefined
    this.binary = binary
    const server = this.managedServerFor(binary)
    const promise = server
      .start()
      .then((endpoint) => {
        this.restartAttempts = 0
        this.nextStartAt = 0
        this.lastStartFailure = undefined
        this.activateGateway(endpoint.gateway, backendFromEndpoint(endpoint))
        return endpoint.gateway
      })
      .catch((cause: unknown) => {
        if (this.closed) return undefined
        const message = cause instanceof Error ? cause.message : String(cause)
        this.logFailure(message)
        this.scheduleRestart()
        return undefined
      })
      .finally(() => {
        this.managedStarting = undefined
      })
    this.managedStarting = promise
    return promise
  }

  private managedServerFor(binary: string): ManagedOpenCodeServer {
    if (this.managedServer && this.serverBinary === binary) return this.managedServer
    this.serverBinary = binary
    this.managedServer = new ManagedOpenCodeServer({
      binary,
      ...(this.options.env ? { env: this.options.env } : {}),
      ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
      ...(this.options.spawn ? { spawn: this.options.spawn } : {}),
      ...(this.options.startupTimeoutMs !== undefined
        ? { startupTimeoutMs: this.options.startupTimeoutMs }
        : {}),
      ...(this.options.stopTimeoutMs !== undefined
        ? { stopTimeoutMs: this.options.stopTimeoutMs }
        : {}),
      ...(this.options.password ? { password: this.options.password } : {}),
      onExit: (info) => this.handleManagedExit(info),
    })
    return this.managedServer
  }

  private handleManagedExit(info: { code: number | null; signal: string | null }): void {
    if (this.closed) return
    this.activeGatewayRef = undefined
    this.log(
      `Local OpenCode server exited (${formatExit(info.code, info.signal)}); restarting.`,
      'error'
    )
    this.scheduleRestart()
  }

  private scheduleRestart(): void {
    if (this.closed || this.restartTimer) return
    const base = this.options.restartDelayMs ?? DEFAULT_RESTART_DELAY_MS
    const max = this.options.restartMaxDelayMs ?? DEFAULT_RESTART_MAX_DELAY_MS
    const delay = Math.min(max, base * 2 ** Math.min(this.restartAttempts, 10))
    this.restartAttempts += 1
    this.nextStartAt = Date.now() + delay
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined
      if (this.closed) return
      // The delay has passed. Timers can fire just before the wall-clock
      // deadline, and a start refused here would never be rescheduled.
      this.nextStartAt = 0
      void this.probe(2_000)
    }, delay)
    this.restartTimer.unref?.()
  }

  private clearRestartTimer(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.restartTimer = undefined
  }

  private resolveBinary(): string | undefined {
    const find = this.options.findBinary ?? findOpenCodeBinary
    const binary = find(this.config.opencodePath, this.options.env)
    if (binary) this.binary = binary
    return binary
  }

  private activeGateway(): OpenCodeGateway {
    if (this.mode === 'managed') {
      const gateway = this.managedServer?.currentGateway()
      if (gateway) return gateway
      throw new AdapterError(
        503,
        'harness_offline',
        'OpenCode is not running; the adapter will start or restart it automatically.'
      )
    }
    if (!this.primary) {
      throw new AdapterError(503, 'harness_offline', 'No OpenCode server is configured')
    }
    return this.primary
  }

  private activateGateway(gateway: OpenCodeGateway, backend: OpenCodeBackend): void {
    if (this.activeGatewayRef === gateway) return
    const previous = this.lastBackend
    this.activeGatewayRef = gateway
    this.lastBackend = backend
    const generation = ++this.generation
    if (this.loggedGeneration !== generation) {
      this.loggedGeneration = generation
      if (previous?.mode === 'configured') {
        const reason = this.fallbackReason ?? 'unreachable'
        this.log(
          `OpenCode server ${previous.url} is unreachable (${reason}); ` +
            `falling back from configured server ${previous.url} to ${describeManagedBackend(backend)}.`,
          'warn'
        )
      } else if (previous?.mode === 'managed') {
        this.log(
          `OpenCode connection: managed server restarted${pidSuffix(backend)} at ${backend.url}`,
          'info'
        )
      } else {
        this.log(
          `OpenCode connection: managed server${pidSuffix(backend)} at ${backend.url}`,
          'info'
        )
      }
    }
    this.notifyBackendChange({ generation, previous, current: backend })
  }

  private logConfiguredBackend(version: string | undefined): void {
    if (this.mode !== 'configured' || this.loggedGeneration === this.generation) return
    this.loggedGeneration = this.generation
    const suffix = version ? ` (OpenCode ${version})` : ''
    this.log(`OpenCode connection: configured server ${this.primaryUrl()}${suffix}`, 'info')
  }

  private notifyBackendChange(change: OpenCodeBackendChange): void {
    for (const listener of [...this.backendListeners]) {
      try {
        listener(change)
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause)
        this.log(`OpenCode backend change listener failed: ${message}`, 'error')
      }
    }
  }

  private warnVersion(version: string | undefined): void {
    const key = version ?? 'unknown'
    if (this.warnedVersions.has(key)) return
    this.warnedVersions.add(key)
    const warning = openCodeVersionWarning(version)
    if (warning) this.log(warning, 'warn')
  }

  private logFailure(message: string): void {
    if (message === this.lastStartFailure) return
    this.lastStartFailure = message
    this.log(message, 'error')
  }

  private primaryUrl(): string {
    return this.config.url ?? ''
  }

  private unreachable(started: number, message: string): OpenCodeProbe {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      code: 'unreachable',
      message,
    }
  }
}

export function createOpenCodeService(
  config: OpenCodeConfig,
  options: OpenCodeServiceOptions = {}
): OpenCodeService {
  return new OpenCodeService(config, options)
}

function describeProbe(probe: OpenCodeProbe): string {
  return probe.message ? `${probe.code}: ${probe.message}` : probe.code
}

function backendFromEndpoint(endpoint: ManagedServerEndpoint): OpenCodeBackend {
  return {
    mode: 'managed',
    url: endpoint.url,
    ...(endpoint.pid !== undefined ? { pid: endpoint.pid } : {}),
  }
}

function pidSuffix(backend: OpenCodeBackend): string {
  return backend.pid !== undefined ? ` (pid ${backend.pid})` : ''
}

function describeManagedBackend(backend: OpenCodeBackend): string {
  return `managed server${pidSuffix(backend)} at ${backend.url}`
}

function formatExit(code: number | null, signal: string | null): string {
  if (code !== null) return `exit ${code}`
  if (signal) return `signal ${signal}`
  return 'unknown exit'
}
