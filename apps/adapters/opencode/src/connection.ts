import { createLogger, type LogLevel } from '@clara/logging'
import type { OpenCodeConfig } from './config.ts'
import { findOpenCodeBinary } from './discover.ts'
import {
  ensureLocalService,
  probeLocalService,
  createLocalServiceGateway,
  readLocalServiceRegistration,
  type LocalServiceEndpoint,
  type LocalServiceRegistration,
  type LocalServiceStartResult,
} from './local-service.ts'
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
const LOCAL_SERVICE_BACKOFF_BASE_MS = 5_000
const LOCAL_SERVICE_BACKOFF_MAX_MS = 60_000
const SWITCH_ACTIVE_TIMEOUT_MS = 500
const LOCAL_SERVICE_PROBE_CAP_MS = 1_000
const DEFAULT_LOCAL_SERVICE_PORTS = new Set(['49374', '49375'])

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

type LocalServiceMode =
  | { status: 'ok'; endpoint: LocalServiceEndpoint; probe: OpenCodeProbe }
  | { status: 'pending'; message: string }
  | { status: 'failed'; message: string }

/**
 * Owns the adapter's connection to OpenCode: a configured server first, then
 * the local OpenCode background service or an adapter-managed local server.
 * Local service discovery and replacement are followed dynamically; a private
 * managed server is only a fallback and is never sticky.
 */
export class OpenCodeService implements OpenCodeAccess {
  private readonly config: OpenCodeConfig
  private readonly options: OpenCodeServiceOptions
  private readonly log: OpenCodeLog
  private readonly primary: OpenCodeGateway | undefined
  private readonly preferLocalService: boolean
  private mode: 'configured' | 'service' | 'managed' | 'idle'
  private binary: string | undefined
  private managedServer: ManagedOpenCodeServer | undefined
  private serverBinary: string | undefined
  private managedStarting: Promise<OpenCodeGateway | undefined> | undefined
  private serviceGateway: OpenCodeGateway | undefined
  private serviceRegistrationKey: string | undefined
  private serviceBackend: OpenCodeBackend | undefined
  private localServiceStarting: Promise<LocalServiceStartResult> | undefined
  private localServiceAttempts = 0
  private nextLocalServiceAttemptAt = 0
  private lastLocalServiceFailure: string | undefined
  private lastLoggedLocalServiceFailure: string | undefined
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
    this.binary = (options.findBinary ?? findOpenCodeBinary)(config.opencodePath, options.env)
    this.primary = config.url
      ? this.makeGateway(config.url, config.username, config.password)
      : undefined
    this.preferLocalService = this.detectLocalServicePreference(config, options.env)
    if (this.primary) {
      this.mode = 'configured'
      this.activeGatewayRef = this.primary
      this.lastBackend = { mode: 'configured', url: this.primaryUrl() }
      this.generation = 1
    } else {
      this.mode = 'idle'
    }
  }

  get client() {
    return this.activeGateway().client
  }

  get activeBackend(): OpenCodeBackend | undefined {
    if (this.mode === 'configured') {
      const url = this.primaryUrl()
      return url ? { mode: 'configured', url } : undefined
    }
    if (this.mode === 'service') {
      return this.serviceBackend ? { ...this.serviceBackend } : undefined
    }
    if (this.mode === 'managed') {
      const endpoint = this.managedServer?.currentEndpoint()
      return endpoint ? backendFromEndpoint(endpoint) : undefined
    }
    return undefined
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
    if (this.closed) return this.unreachable(started, 'The adapter is shutting down')

    if (this.mode === 'configured') {
      if (this.preferLocalService) return this.probeLocalServiceMode(timeoutMs, started, run)
      return this.probeConfiguredMode(timeoutMs, started, run)
    }
    if (this.mode === 'service') return this.probeActiveService(timeoutMs, started, run)
    if (this.mode === 'managed') return this.probeManagedMode(timeoutMs, started, run)
    return this.probeLocalServiceMode(timeoutMs, started, run)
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

  private async probeConfiguredMode(
    timeoutMs: number,
    started: number,
    run: boolean
  ): Promise<OpenCodeProbe> {
    const primary = this.primary
    if (!primary) return this.unreachable(started, 'No OpenCode server is configured')
    const result = await primary.probe(timeoutMs)
    if (result.ok) {
      this.logConfiguredBackend(result.version)
      this.warnVersion(result.version)
      return result
    }
    if (!run || (result.code !== 'unreachable' && result.code !== 'timeout')) return result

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
    return this.probeManaged(timeoutMs, started, true)
  }

  private async probeLocalServiceMode(
    timeoutMs: number,
    started: number,
    run: boolean
  ): Promise<OpenCodeProbe> {
    const registration = readLocalServiceRegistration(this.options.env)
    let lastProbe: OpenCodeProbe | undefined
    if (registration) {
      const key = serviceRegistrationKey(registration)
      const gateway =
        this.mode === 'service' && this.serviceRegistrationKey === key && this.serviceGateway
          ? this.serviceGateway
          : createLocalServiceGateway(registration, {
              ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
              ...(this.config.password ? { password: this.config.password } : {}),
            })
      lastProbe = await gateway.probe(timeoutMs)
      if (lastProbe.ok) {
        if (gateway !== this.activeGatewayRef || this.mode !== 'service') {
          this.activateService(registration, gateway, lastProbe.version)
        } else {
          this.warnVersion(lastProbe.version)
        }
        return lastProbe
      }
      if (lastProbe.code === 'auth' || lastProbe.code === 'http') return lastProbe
    } else {
      lastProbe = this.unreachable(started, 'The local OpenCode service is not running')
    }
    if (!run) return lastProbe
    return this.tryStartLocalService(timeoutMs, started, lastProbe)
  }

  private async probeActiveService(
    timeoutMs: number,
    started: number,
    run: boolean
  ): Promise<OpenCodeProbe> {
    const registration = readLocalServiceRegistration(this.options.env)
    if (registration) {
      const key = serviceRegistrationKey(registration)
      const changed = key !== this.serviceRegistrationKey
      const gateway =
        changed || !this.serviceGateway
          ? createLocalServiceGateway(registration, {
              ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
              ...(this.config.password ? { password: this.config.password } : {}),
            })
          : this.serviceGateway
      const result = await gateway.probe(timeoutMs)
      if (result.ok) {
        if (changed) this.activateService(registration, gateway, result.version)
        else this.warnVersion(result.version)
        return result
      }
      if (result.code === 'auth' || result.code === 'http') return result
    } else if (this.serviceGateway) {
      const existing = await this.serviceGateway.probe(timeoutMs)
      if (existing.ok) {
        this.warnVersion(existing.version)
        return existing
      }
      if (existing.code === 'auth' || existing.code === 'http') return existing
    }
    if (!run) return this.unreachable(started, 'The local OpenCode service is not running')
    return this.tryStartLocalService(
      timeoutMs,
      started,
      this.unreachable(started, 'The local OpenCode service is not running')
    )
  }

  private async tryStartLocalService(
    timeoutMs: number,
    started: number,
    lastProbe: OpenCodeProbe
  ): Promise<OpenCodeProbe> {
    const binary = this.binary ?? this.resolveBinary()
    if (!binary) {
      if (!this.noBinaryLogged) {
        this.noBinaryLogged = true
        this.log(
          'No OpenCode binary was found; install OpenCode or configure its path for the local service.',
          'error'
        )
      }
      return lastProbe
    }
    if (Date.now() < this.nextLocalServiceAttemptAt) {
      return this.unreachable(
        started,
        this.lastLocalServiceFailure ?? 'Waiting to retry the local OpenCode service'
      )
    }
    const outcome = await this.awaitLocalServiceStart(binary, timeoutMs, started)
    if (outcome.status === 'ok') return outcome.probe
    if (outcome.status === 'pending') return this.unreachable(started, outcome.message)

    this.fallbackReason = outcome.message
    const previous = this.lastBackend
    if (previous?.mode !== 'configured' && previous?.mode !== 'service') {
      if (this.lastLoggedLocalServiceFailure !== outcome.message) {
        this.lastLoggedLocalServiceFailure = outcome.message
        this.log(
          `OpenCode local service unavailable (${outcome.message}); using a managed server.`,
          'warn'
        )
      }
    }
    return this.probeManaged(timeoutMs, started, true)
  }

  private async awaitLocalServiceStart(
    binary: string,
    timeoutMs: number,
    started: number
  ): Promise<LocalServiceMode> {
    const promise = this.beginLocalServiceStart(binary)
    const remaining = Math.max(1, timeoutMs - (Date.now() - started))
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), remaining)
      timer.unref?.()
    })
    try {
      const outcome = await Promise.race([promise, timeout])
      if (outcome === 'timeout') {
        return { status: 'pending', message: 'Waiting for the local OpenCode service to start' }
      }
      if (outcome.ok) return { status: 'ok', endpoint: outcome.endpoint, probe: outcome.probe }
      return { status: 'failed', message: outcome.message }
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  private beginLocalServiceStart(binary: string): Promise<LocalServiceStartResult> {
    if (this.localServiceStarting) return this.localServiceStarting
    let promise: Promise<LocalServiceStartResult>
    promise = Promise.resolve()
      .then(() =>
        ensureLocalService(binary, {
          ...(this.options.env ? { env: this.options.env } : {}),
          ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
          ...(this.options.spawn ? { spawn: this.options.spawn } : {}),
          ...(this.options.startupTimeoutMs !== undefined
            ? { startupTimeoutMs: this.options.startupTimeoutMs }
            : {}),
          ...(this.config.password ? { password: this.config.password } : {}),
        })
      )
      .catch((cause: unknown): LocalServiceStartResult => ({
        ok: false,
        message: cause instanceof Error ? cause.message : String(cause),
      }))
      .then(async (result) => {
        if (this.closed) return result
        if (result.ok) {
          this.localServiceAttempts = 0
          this.nextLocalServiceAttemptAt = 0
          this.lastLocalServiceFailure = undefined
          await this.activateServiceIfSafe(result.endpoint, result.probe.version)
        } else {
          this.localServiceAttempts += 1
          const delay = Math.min(
            LOCAL_SERVICE_BACKOFF_MAX_MS,
            LOCAL_SERVICE_BACKOFF_BASE_MS * 2 ** Math.min(this.localServiceAttempts - 1, 4)
          )
          this.nextLocalServiceAttemptAt = Date.now() + delay
          this.lastLocalServiceFailure = result.message
        }
        return result
      })
      .finally(() => {
        if (this.localServiceStarting === promise) this.localServiceStarting = undefined
      })
    this.localServiceStarting = promise
    return promise
  }

  private async activateServiceIfSafe(
    endpoint: LocalServiceEndpoint,
    version?: string
  ): Promise<void> {
    if (this.closed) return
    if (this.mode === 'managed' && !(await this.managedCanSwitch())) return
    this.activateService(endpoint.registration, endpoint.gateway, version)
    if (this.mode === 'service') await this.stopManagedAfterSwitch()
  }

  private async probeManagedMode(
    timeoutMs: number,
    started: number,
    run: boolean
  ): Promise<OpenCodeProbe> {
    if (run && this.preferLocalService) {
      const registration = readLocalServiceRegistration(this.options.env)
      if (registration) {
        const local = await probeLocalService(
          registration,
          Math.min(timeoutMs, LOCAL_SERVICE_PROBE_CAP_MS),
          {
            ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
            ...(this.config.password ? { password: this.config.password } : {}),
          }
        )
        if (local.probe.ok && (await this.managedCanSwitch())) {
          this.activateService(registration, local.gateway, local.probe.version)
          await this.stopManagedAfterSwitch()
          this.warnVersion(local.probe.version)
          return local.probe
        }
      }
    } else if (run && this.primary) {
      const primary = await this.primary.probe(Math.min(timeoutMs, LOCAL_SERVICE_PROBE_CAP_MS))
      if (primary.ok && (await this.managedCanSwitch())) {
        this.activateGateway(
          this.primary,
          { mode: 'configured', url: this.primaryUrl() },
          primary.version
        )
        await this.stopManagedAfterSwitch()
        this.warnVersion(primary.version)
        return primary
      }
    }
    return this.probeManaged(timeoutMs, started, run)
  }

  private async probeManaged(
    timeoutMs: number,
    started: number,
    run: boolean
  ): Promise<OpenCodeProbe> {
    const existing = this.managedServer?.currentGateway()
    if (existing) {
      const endpoint = this.managedServer?.currentEndpoint()
      if (endpoint) this.activateGateway(existing, backendFromEndpoint(endpoint))
      const result = await existing.probe(timeoutMs)
      if (result.ok) this.warnVersion(result.version)
      return result
    }
    if (!run) {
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

  private async managedCanSwitch(): Promise<boolean> {
    const gateway = this.managedServer?.currentGateway()
    if (!gateway) return true
    try {
      const active = await gateway.client.session.active({
        signal: AbortSignal.timeout(SWITCH_ACTIVE_TIMEOUT_MS),
      })
      return Object.keys(active ?? {}).length === 0
    } catch {
      return false
    }
  }

  private async stopManagedAfterSwitch(): Promise<void> {
    this.clearRestartTimer()
    this.restartAttempts = 0
    this.nextStartAt = 0
    const server = this.managedServer
    this.managedServer = undefined
    if (server) await server.stop().catch(() => undefined)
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
    if (this.closed || this.mode !== 'managed') return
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
    if (this.mode === 'service' && this.serviceGateway) return this.serviceGateway
    if (this.mode === 'configured' && this.primary) return this.primary
    if (this.mode === 'managed') {
      const gateway = this.managedServer?.currentGateway()
      if (gateway) return gateway
      throw new AdapterError(
        503,
        'harness_offline',
        'OpenCode is not running; the adapter will start or restart it automatically.'
      )
    }
    if (this.mode === 'idle') {
      throw new AdapterError(
        503,
        'harness_offline',
        'OpenCode is not running; the adapter will start or restart it automatically.'
      )
    }
    throw new AdapterError(503, 'harness_offline', 'No OpenCode server is configured')
  }

  private activateService(
    registration: LocalServiceRegistration,
    gateway: OpenCodeGateway,
    version?: string
  ): void {
    const backend: OpenCodeBackend = {
      mode: 'service',
      url: registration.url,
      ...(registration.pid !== undefined ? { pid: registration.pid } : {}),
    }
    this.serviceGateway = gateway
    this.serviceRegistrationKey = serviceRegistrationKey(registration)
    this.serviceBackend = backend
    this.activateGateway(gateway, backend, version)
  }

  private activateGateway(
    gateway: OpenCodeGateway,
    backend: OpenCodeBackend,
    version?: string
  ): void {
    if (this.activeGatewayRef === gateway) return
    const previous = this.lastBackend
    this.activeGatewayRef = gateway
    this.lastBackend = backend
    this.mode = backend.mode
    const generation = ++this.generation
    if (this.loggedGeneration !== generation) {
      this.loggedGeneration = generation
      this.logBackendSwitch(previous, backend, version)
    }
    this.notifyBackendChange({ generation, previous, current: backend })
  }

  private logBackendSwitch(
    previous: OpenCodeBackend | undefined,
    current: OpenCodeBackend,
    version?: string
  ): void {
    if (previous?.mode === 'configured' && current.mode === 'managed') {
      const reason = this.fallbackReason ?? 'unreachable'
      this.log(
        `OpenCode server ${previous.url} is unreachable (${reason}); ` +
          `falling back from configured server ${previous.url} to ${describeManagedBackend(current)}.`,
        'warn'
      )
      return
    }
    if (previous?.mode === 'service' && current.mode === 'managed') {
      const reason = this.fallbackReason ?? 'unreachable'
      this.log(
        `Local OpenCode service ${previous.url} is unavailable (${reason}); ` +
          `falling back to ${describeManagedBackend(current)}.`,
        'warn'
      )
      return
    }
    if (current.mode === 'managed') {
      if (previous?.mode === 'managed') {
        this.log(
          `OpenCode connection: managed server restarted${pidSuffix(current)} at ${current.url}`,
          'info'
        )
      } else {
        this.log(
          `OpenCode connection: managed server${pidSuffix(current)} at ${current.url}`,
          'info'
        )
      }
      return
    }
    if (current.mode === 'service') {
      if (previous?.mode === 'service') {
        if (previous.url === current.url && previous.pid !== current.pid) {
          this.log(
            `OpenCode connection: local OpenCode service restarted${pidSuffix(current)} at ${current.url}`,
            'info'
          )
        } else {
          this.log(
            `OpenCode connection: local OpenCode service switched${pidSuffix(current)} at ${current.url}`,
            'info'
          )
        }
      } else if (previous?.mode === 'managed') {
        this.log(
          `OpenCode connection: reattached to local OpenCode service${pidSuffix(current)} at ${current.url}`,
          'info'
        )
      } else {
        this.log(
          `OpenCode connection: local OpenCode service${pidSuffix(current)} at ${current.url}`,
          'info'
        )
      }
      return
    }
    if (current.mode === 'configured') {
      const suffix = version ? ` (OpenCode ${version})` : ''
      this.log(
        `OpenCode connection: reconnected to configured server ${current.url}${suffix}`,
        'info'
      )
    }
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

  private detectLocalServicePreference(
    config: OpenCodeConfig,
    env: NodeJS.ProcessEnv | undefined
  ): boolean {
    if (!config.url) return true
    if (config.localService === true) return true
    const registration = readLocalServiceRegistration(env)
    if (registration && sameUrl(registration.url, config.url)) return true
    return isDefaultLocalServiceUrl(config.url)
  }

  private makeGateway(url: string, username?: string, password?: string): OpenCodeGateway {
    return new OpenCodeGateway({
      url,
      username: username || 'opencode',
      ...(password ? { password } : {}),
      ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
    })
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

function serviceRegistrationKey(registration: LocalServiceRegistration): string {
  return JSON.stringify([
    registration.url,
    registration.password ?? '',
    registration.pid ?? null,
    registration.id ?? '',
  ])
}

function sameUrl(left: string, right: string): boolean {
  return left.replace(/\/+$/, '') === right.replace(/\/+$/, '')
}

function isDefaultLocalServiceUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname)) return false
    return DEFAULT_LOCAL_SERVICE_PORTS.has(parsed.port)
  } catch {
    return false
  }
}

function formatExit(code: number | null, signal: string | null): string {
  if (code !== null) return `exit ${code}`
  if (signal) return `signal ${signal}`
  return 'unknown exit'
}
