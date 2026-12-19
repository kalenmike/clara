import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type {
  PanelSshLink,
  PanelSshLinkAdapter,
  PanelSshLinkAdapterState,
  PanelSshLinkInput,
  PanelSshLinkList,
  PanelSshLinkLogEntry,
  PanelSshLinkLogsResponse,
  PanelSshLinkResponse,
  PanelSshLinkState,
  PanelSshLinkUpdate,
} from '@clara/shared-types'
import type { ServerConfig } from '../config.ts'
import { PanelControlError } from '../panel/controls.ts'
import {
  adapterServiceCommand,
  buildForwardArgs,
  buildRemoteCommandArgs,
  FORWARD_READY_MARKER,
  validateAdapterKind,
  type AdapterServiceSubcommand,
} from './commands.ts'
import { ADAPTER_LOG_MAX_LINES, LinkLogRing, boundAdapterLines, clipLogLine } from './logs.ts'
import { SshLinkStore, type StoredSshLink } from './store.ts'
import {
  linkFieldsFromStored,
  mergeSshLinkUpdate,
  validateFingerprint,
  validateLinkId,
  validateSshLinkCreate,
  validateSshLinkUpdate,
} from './validation.ts'

const DEFAULT_RETRY_BASE_MS = 1_000
const DEFAULT_RETRY_MAX_MS = 30_000
const DEFAULT_KILL_GRACE_MS = 1_500
const DEFAULT_COMMAND_TIMEOUT_MS = 10_000
const DEFAULT_READY_TIMEOUT_MS = 15_000
const DEFAULT_LOG_LIMIT = 200
const MAX_LOG_LIMIT = 500
const MAX_ERROR_LENGTH = 400
const MAX_STDERR_LINES = 8
const MAX_COMMAND_OUTPUT = 256 * 1024

export type SshLinkConnection = {
  id: string
  /** Stable harness identity; falls back to `id` when omitted. */
  harnessId?: string
  kind: string
  label: string
  fingerprint?: string
  /** Additional fingerprints, e.g. the pairing fingerprint that enrolled it. */
  fingerprints?: string[]
  online: boolean
}

export type SshForwardExit = {
  code: number | null
  signal: NodeJS.Signals | null
  error?: string
}

export type SshForwardProcess = {
  pid?: number
  kill: (signal?: NodeJS.Signals) => void
}

export type SshForwardSpawnInput = {
  args: string[]
  onLine: (line: string, stream?: 'stdout' | 'stderr') => void
  onExit: (result: SshForwardExit) => void
}

export type SshForwardSpawner = (input: SshForwardSpawnInput) => SshForwardProcess

export type SshCommandResult = {
  stdout: string
  stderr: string
  exitCode: number | null
  timedOut?: boolean
  error?: string
}

export type SshCommandRunner = (
  args: string[],
  options: { timeoutMs: number }
) => Promise<SshCommandResult>

export type SshLinkLogQuery = {
  source?: 'link' | 'adapter'
  harnessId?: string
  limit?: number
}

export type SshLinkServiceOptions = {
  config: ServerConfig
  /** Read the current paired harness connections (for adapter association). */
  connections: () => SshLinkConnection[]
  /** Resolve the live hub local port lazily; falls back to config.local.port. */
  localPort?: () => number | undefined
  spawn?: SshForwardSpawner
  runCommand?: SshCommandRunner
  now?: () => number
  retryBaseMs?: number
  retryMaxMs?: number
  killGraceMs?: number
  commandTimeoutMs?: number
  readyTimeoutMs?: number
  logMaxEntries?: number
  log?: (message: string, detail?: unknown) => void
}

type RunningForward = {
  generation: number
  handle: SshForwardProcess
  ready: boolean
  readySettled: boolean
  readyWaiters: Array<(ready: boolean) => void>
  readyTimer?: NodeJS.Timeout
  exited: boolean
  exitWaiters: Array<() => void>
}

type AdapterRuntime = {
  phase?: 'starting' | 'stopping'
  /** Absent until an action or status check establishes the remote state. */
  remoteRunning?: boolean
  error?: string
  checkedAt?: string
}

type AdapterLogCache = {
  lines: string[]
  at: string
  truncated: boolean
}

type LinkRuntime = {
  generation: number
  process?: RunningForward
  closing: boolean
  reachable: boolean
  forwardError?: string
  actionError?: string
  logError?: string
  retryAttempt: number
  retryTimer?: NodeJS.Timeout
  lastStderr: string[]
  since: string
  lastState?: PanelSshLinkState
  logs: LinkLogRing
  adapters: Map<string, AdapterRuntime>
  adapterLogs: Map<string, AdapterLogCache>
}

/**
 * Hub-owned SSH reverse-forward host links. One service instance supervises
 * every link process, persists desired state, controls remote adapters through
 * fixed ssh service commands, and exposes the panel control surface.
 */
export class SshLinkService {
  private readonly options: SshLinkServiceOptions
  private readonly store: SshLinkStore
  private readonly records = new Map<string, StoredSshLink>()
  private readonly runtimes = new Map<string, LinkRuntime>()
  private readonly now: () => number
  private readonly spawnForwardProcess: SshForwardSpawner
  private readonly runSsh: SshCommandRunner
  private started = false
  private paused = false
  private closed = false

  constructor(options: SshLinkServiceOptions) {
    this.options = options
    this.now = options.now ?? (() => Date.now())
    this.spawnForwardProcess = options.spawn ?? defaultSpawner
    this.runSsh = options.runCommand ?? defaultCommandRunner
    this.store = new SshLinkStore(options.config.configDir, options.log)
    for (const record of this.store.load()) {
      this.records.set(record.id, record)
      this.runtimes.set(record.id, this.createRuntime(record))
    }
  }

  async start(): Promise<void> {
    if (this.closed || (this.started && !this.paused)) return
    this.started = true
    this.paused = false
    for (const record of this.records.values()) {
      if (record.desired !== 'up') continue
      const runtime = this.runtime(record.id)
      void this.startForward(record, runtime).catch(() => false)
    }
  }

  /**
   * Stop timers and child processes without changing persisted desired state.
   * A later `start()` resumes the desired-up links.
   */
  async pause(): Promise<void> {
    if (this.closed || !this.started || this.paused) return
    this.paused = true
    const pending: Promise<void>[] = []
    for (const runtime of this.runtimes.values()) {
      this.clearRetry(runtime)
      pending.push(this.terminateForward(runtime))
    }
    await Promise.all(pending)
  }

  /** Stop timers and child processes without changing persisted desired state. */
  async closeAll(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.started = false
    const pending: Promise<void>[] = []
    for (const runtime of this.runtimes.values()) {
      this.clearRetry(runtime)
      pending.push(this.terminateForward(runtime))
    }
    await Promise.all(pending)
  }

  list(): PanelSshLinkList {
    const links = [...this.records.values()]
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map((record) => this.panelLink(record, this.runtime(record.id)))
    return { links }
  }

  getLink(id: string): PanelSshLink {
    const record = this.requireRecord(id)
    return this.panelLink(record, this.runtime(record.id))
  }

  /** Harness ids currently carried by any SSH host link. */
  forwardHarnessIds(): ReadonlySet<string> {
    const ids = new Set<string>()
    for (const record of this.records.values()) {
      for (const connection of this.attachedConnections(record)) {
        ids.add(this.connectionId(connection))
      }
    }
    return ids
  }

  /**
   * Find the one link for an SSH target, or create it. A second harness on the
   * same host uses the same reverse forward and remote port.
   */
  ensureForTarget(value: PanelSshLinkInput): PanelSshLinkResponse {
    const input = validateSshLinkCreate(value)
    for (const record of this.records.values()) {
      const fields = validateSshLinkCreate(linkFieldsFromStored(record))
      if (fields.target.targetKey === input.target.targetKey) {
        return { link: this.panelLink(record, this.runtime(record.id)) }
      }
    }
    return this.create(value)
  }

  create(value: PanelSshLinkInput): PanelSshLinkResponse {
    const input = validateSshLinkCreate(value)
    this.assertUnique(input.target.targetKey)
    const timestamp = this.iso()
    const record: StoredSshLink = {
      id: randomUUID(),
      name: input.name,
      ...(input.alias ? { alias: input.alias } : {}),
      ...(input.hostname ? { hostname: input.hostname } : {}),
      ...(input.user ? { user: input.user } : {}),
      ...(input.port !== undefined ? { port: input.port } : {}),
      remotePort: input.remotePort,
      desired: 'down',
      adapterFingerprints: [],
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    this.records.set(record.id, record)
    const runtime = this.createRuntime(record)
    this.runtimes.set(record.id, runtime)
    this.persist()
    return { link: this.panelLink(record, runtime) }
  }

  async update(id: string, update: PanelSshLinkUpdate): Promise<PanelSshLinkResponse> {
    const record = this.requireRecord(id)
    const runtime = this.runtime(record.id)
    const parsed = validateSshLinkUpdate(update)
    const merged = mergeSshLinkUpdate(record, parsed)
    this.assertUnique(merged.target.targetKey, record.id)

    const connectionChanged =
      record.remotePort !== merged.remotePort ||
      (record.alias ?? '') !== (merged.alias ?? '') ||
      (record.hostname ?? '') !== (merged.hostname ?? '') ||
      (record.user ?? '') !== (merged.user ?? '') ||
      record.port !== merged.port
    const wasDesiredUp = record.desired === 'up'
    if (connectionChanged && (runtime.process || wasDesiredUp)) {
      await this.closeLink(record, runtime)
    }

    record.name = merged.name
    if (merged.alias) record.alias = merged.alias
    else delete record.alias
    if (merged.hostname) record.hostname = merged.hostname
    else delete record.hostname
    if (merged.user) record.user = merged.user
    else delete record.user
    if (merged.port !== undefined) record.port = merged.port
    else delete record.port
    record.remotePort = merged.remotePort
    if (connectionChanged) record.desired = wasDesiredUp ? 'up' : 'down'
    record.updatedAt = this.iso()
    this.persist()
    if (connectionChanged && wasDesiredUp) return this.open(record.id)
    return { link: this.panelLink(record, runtime) }
  }

  async remove(id: string): Promise<{ ok: true }> {
    const record = this.requireRecord(id)
    const runtime = this.runtime(record.id)
    await this.closeLink(record, runtime)
    this.clearRetry(runtime)
    this.records.delete(id)
    this.runtimes.delete(id)
    this.persist()
    return { ok: true }
  }

  async open(id: string): Promise<PanelSshLinkResponse> {
    const record = this.requireRecord(id)
    const runtime = this.runtime(record.id)
    this.clearRetry(runtime)
    runtime.retryAttempt = 0
    runtime.forwardError = undefined
    runtime.actionError = undefined
    runtime.logError = undefined
    for (const adapter of runtime.adapters.values()) {
      adapter.error = undefined
      adapter.phase = undefined
    }
    if (record.desired !== 'up') {
      record.desired = 'up'
      record.updatedAt = this.iso()
      this.persist()
    }
    const up = await this.startForward(record, runtime)
    if (up) await this.startAllAttached(record, runtime)
    return { link: this.panelLink(record, runtime) }
  }

  /** Ensure a link is up without re-starting adapters that are already attached. */
  async ensureOpen(id: string): Promise<PanelSshLinkResponse> {
    const record = this.requireRecord(id)
    const runtime = this.runtime(record.id)
    if (record.desired === 'up' && runtime.process && runtime.reachable) {
      return { link: this.panelLink(record, runtime) }
    }
    return this.open(id)
  }

  async close(id: string): Promise<PanelSshLinkResponse> {
    const record = this.requireRecord(id)
    const runtime = this.runtime(record.id)
    await this.closeLink(record, runtime)
    return { link: this.panelLink(record, runtime) }
  }

  async refresh(id: string): Promise<PanelSshLinkResponse> {
    const record = this.requireRecord(id)
    const runtime = this.runtime(record.id)
    if (record.desired === 'up') {
      if (!runtime.process) this.clearRetry(runtime)
      const up = await this.startForward(record, runtime)
      if (up) {
        for (const connection of this.attachedConnections(record)) {
          await this.refreshAdapter(record, runtime, connection)
        }
      }
    }
    return { link: this.panelLink(record, runtime) }
  }

  async attachFingerprint(id: string, fingerprint: string): Promise<PanelSshLinkResponse> {
    const record = this.requireRecord(id)
    const runtime = this.runtime(record.id)
    const value = validateFingerprint(fingerprint)
    if (!record.adapterFingerprints.includes(value)) {
      record.adapterFingerprints = [...record.adapterFingerprints, value]
      record.updatedAt = this.iso()
      this.persist()
    }
    return { link: this.panelLink(record, runtime) }
  }

  async startAdapter(id: string, harnessId: string): Promise<PanelSshLinkResponse> {
    const record = this.requireRecord(id)
    const runtime = this.runtime(record.id)
    const connection = this.requireConnection(record, harnessId)
    if (record.desired !== 'up') {
      record.desired = 'up'
      record.updatedAt = this.iso()
      this.persist()
    }
    this.clearRetry(runtime)
    runtime.retryAttempt = 0
    const up = await this.startForward(record, runtime)
    if (!up || !runtime.reachable || !runtime.process) {
      const state = this.adapterState(runtime, connection)
      state.phase = undefined
      state.error = runtime.forwardError ?? 'The SSH link is not reachable.'
      return { link: this.panelLink(record, runtime) }
    }
    await this.startAdapterOnLink(record, runtime, connection)
    return { link: this.panelLink(record, runtime) }
  }

  async stopAdapter(id: string, harnessId: string): Promise<PanelSshLinkResponse> {
    const record = this.requireRecord(id)
    const runtime = this.runtime(record.id)
    const connection = this.requireConnection(record, harnessId)
    const state = this.adapterState(runtime, connection)
    if (!runtime.process || !runtime.reachable) {
      state.phase = undefined
      state.error = 'The SSH link is not reachable; the adapter could not be stopped.'
      return { link: this.panelLink(record, runtime) }
    }
    state.phase = 'stopping'
    state.error = undefined
    try {
      const report = await this.runServiceCommand(record, connection.kind, 'stop')
      if (report.error) {
        state.remoteRunning = report.running === true
        state.error = clip(report.error)
      } else if (report.running === true) {
        state.remoteRunning = true
        state.error = 'The adapter is still running.'
      } else {
        state.remoteRunning = false
        state.error = undefined
      }
    } catch (cause) {
      state.error = clip(errorMessage(cause))
    } finally {
      state.phase = undefined
    }
    return { link: this.panelLink(record, runtime) }
  }

  async logs(id: string, query: SshLinkLogQuery = {}): Promise<PanelSshLinkLogsResponse> {
    const record = this.requireRecord(id)
    const runtime = this.runtime(record.id)
    const limit = normalizeLogLimit(query.limit)
    const source = query.source
    if (source !== undefined && source !== 'link' && source !== 'adapter') {
      throw new PanelControlError(400, 'invalid_query', 'The log source must be link or adapter')
    }

    const attached =
      source === 'link'
        ? []
        : this.attachedConnections(record).filter(
            (connection) => !query.harnessId || this.connectionId(connection) === query.harnessId
          )
    if (query.harnessId && source !== 'link' && attached.length === 0) {
      throw new PanelControlError(
        404,
        'adapter_not_found',
        'That adapter is not attached to this SSH link.'
      )
    }

    let truncated = false
    const entries: PanelSshLinkLogEntry[] = []
    if (source !== 'adapter') {
      const linkEntries = runtime.logs.entries()
      if (runtime.logs.truncated) truncated = true
      entries.push(...linkEntries)
    }

    if (source !== 'link') {
      const errors: string[] = []
      for (const connection of attached) {
        const result = await this.adapterLogs(record, runtime, connection, limit)
        if (result.truncated) truncated = true
        if (result.error) errors.push(result.error)
        entries.push(...result.entries)
      }
      runtime.logError = errors.length > 0 ? clip(errors[errors.length - 1] ?? '') : undefined
    }

    entries.sort((left, right) => left.at.localeCompare(right.at))
    if (entries.length > limit) {
      entries.splice(0, entries.length - limit)
      truncated = true
    }
    return { linkId: record.id, entries, truncated }
  }

  private async adapterLogs(
    record: StoredSshLink,
    runtime: LinkRuntime,
    connection: SshLinkConnection,
    limit: number
  ): Promise<{ entries: PanelSshLinkLogEntry[]; truncated: boolean; error?: string }> {
    const harnessId = this.connectionId(connection)
    const cached = runtime.adapterLogs.get(harnessId)
    const useCache = (
      truncated: boolean,
      error?: string
    ): { entries: PanelSshLinkLogEntry[]; truncated: boolean; error?: string } => {
      const entries = (cached?.lines ?? []).map((line) => ({
        at: cached?.at ?? this.iso(),
        source: 'adapter' as const,
        harnessId,
        line,
      }))
      return {
        entries,
        truncated: truncated || cached?.truncated === true,
        ...(error ? { error } : {}),
      }
    }

    if (!runtime.process || !runtime.reachable) {
      if (record.desired === 'up') {
        return useCache(
          true,
          `${connection.kind} adapter logs are unavailable while the SSH link is unreachable.`
        )
      }
      return useCache(false)
    }

    let result: SshCommandResult
    try {
      result = await this.runRemote(record, connection.kind, 'logs', {
        tail: Math.min(limit, ADAPTER_LOG_MAX_LINES),
      })
    } catch (cause) {
      return useCache(
        true,
        `Could not read ${connection.kind} adapter logs: ${errorMessage(cause)}`
      )
    }
    const failure = commandFailure(result)
    if (failure) {
      return useCache(true, `Could not read ${connection.kind} adapter logs: ${failure}`)
    }
    const parsed = parseLogsReport(result.stdout, connection.kind)
    if (typeof parsed === 'string') {
      return useCache(true, `Could not read ${connection.kind} adapter logs: ${parsed}`)
    }
    const bounded = boundAdapterLines(parsed.lines, ADAPTER_LOG_MAX_LINES)
    const cache: AdapterLogCache = {
      lines: bounded.lines,
      at: this.iso(),
      truncated: bounded.truncated,
    }
    runtime.adapterLogs.set(harnessId, cache)
    const entries = cache.lines.map((line) => ({
      at: cache.at,
      source: 'adapter' as const,
      harnessId,
      line,
    }))
    return {
      entries,
      truncated: bounded.truncated,
      ...(parsed.error ? { error: `${connection.kind} adapter logs: ${parsed.error}` } : {}),
    }
  }

  private async startAllAttached(record: StoredSshLink, runtime: LinkRuntime): Promise<void> {
    if (!runtime.process || !runtime.reachable) return
    for (const connection of this.attachedConnections(record)) {
      await this.startAdapterOnLink(record, runtime, connection)
    }
  }

  private async startAdapterOnLink(
    record: StoredSshLink,
    runtime: LinkRuntime,
    connection: SshLinkConnection
  ): Promise<void> {
    const state = this.adapterState(runtime, connection)
    state.phase = 'starting'
    state.error = undefined
    try {
      const report = await this.runServiceCommand(record, connection.kind, 'start')
      state.remoteRunning = report.running === true
      if (report.error) {
        state.error = clip(report.error)
      } else if (report.running !== true) {
        state.error = 'The adapter did not start.'
      } else {
        state.error = undefined
      }
    } catch (cause) {
      state.remoteRunning = false
      state.error = clip(errorMessage(cause))
    } finally {
      state.phase = undefined
      state.checkedAt = this.iso()
    }
  }

  private async refreshAdapter(
    record: StoredSshLink,
    runtime: LinkRuntime,
    connection: SshLinkConnection
  ): Promise<void> {
    const state = this.adapterState(runtime, connection)
    try {
      const report = await this.runServiceCommand(record, connection.kind, 'status')
      state.remoteRunning = report.running === true
      state.error = report.error ? clip(report.error) : undefined
    } catch (cause) {
      state.error = clip(errorMessage(cause))
    } finally {
      state.checkedAt = this.iso()
    }
  }

  private async closeLink(record: StoredSshLink, runtime: LinkRuntime): Promise<void> {
    this.clearRetry(runtime)
    if (record.desired === 'down' && !runtime.process) {
      runtime.reachable = false
      return
    }
    await this.stopAdaptersForClose(record, runtime)
    await this.terminateForward(runtime)
    record.desired = 'down'
    record.updatedAt = this.iso()
    runtime.reachable = false
    runtime.forwardError = undefined
    runtime.logError = undefined
    runtime.retryAttempt = 0
    this.persist()
  }

  private async stopAdaptersForClose(record: StoredSshLink, runtime: LinkRuntime): Promise<void> {
    const reachable = Boolean(runtime.process && runtime.reachable)
    for (const connection of this.attachedConnections(record)) {
      const state = this.adapterState(runtime, connection)
      state.phase = 'stopping'
      state.error = undefined
      if (!reachable) {
        const message = `The SSH link is unreachable; the ${connection.kind} adapter could not be stopped.`
        state.phase = undefined
        state.error = message
        runtime.actionError = runtime.actionError ?? message
        continue
      }
      try {
        const report = await this.runServiceCommand(record, connection.kind, 'stop')
        if (report.error) {
          state.remoteRunning = report.running === true
          state.error = clip(report.error)
          runtime.actionError =
            runtime.actionError ??
            `Could not stop the ${connection.kind} adapter: ${clip(report.error)}`
        } else if (report.running === true) {
          state.remoteRunning = true
          state.error = 'The adapter is still running.'
          runtime.actionError =
            runtime.actionError ?? `The ${connection.kind} adapter is still running.`
        } else {
          state.remoteRunning = false
          state.error = undefined
        }
      } catch (cause) {
        state.error = clip(errorMessage(cause))
        runtime.actionError =
          runtime.actionError ??
          `Could not stop the ${connection.kind} adapter: ${clip(errorMessage(cause))}`
      } finally {
        state.phase = undefined
      }
    }
  }

  private async runServiceCommand(
    record: StoredSshLink,
    kind: string,
    sub: AdapterServiceSubcommand,
    options: { tail?: number } = {}
  ): Promise<{ running?: boolean; error?: string }> {
    validateAdapterKind(kind)
    const result = await this.runRemote(record, kind, sub, options)
    const failure = commandFailure(result)
    if (failure) throw new Error(failure)
    if (sub === 'logs') {
      const report = parseLogsReport(result.stdout, kind)
      if (typeof report === 'string') throw new Error(report)
      return { ...(report.error ? { error: report.error } : {}) }
    }
    const report = parseActionReport(result.stdout, kind)
    if (typeof report === 'string') throw new Error(report)
    return report
  }

  private async runRemote(
    record: StoredSshLink,
    kind: string,
    sub: AdapterServiceSubcommand,
    options: { tail?: number } = {}
  ): Promise<SshCommandResult> {
    const target = validateSshLinkCreate(linkFieldsFromStored(record)).target
    const remoteCommand = adapterServiceCommand(kind, sub, options)
    const args = buildRemoteCommandArgs(target, remoteCommand)
    const timeoutMs = this.options.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS
    return this.runSsh(args, { timeoutMs })
  }

  private startForward(record: StoredSshLink, runtime: LinkRuntime): Promise<boolean> {
    if (this.closed) return Promise.resolve(false)
    const existing = runtime.process
    if (existing) {
      if (existing.ready) return Promise.resolve(true)
      return this.waitForForwardReady(existing)
    }
    const localPort = this.options.localPort?.() ?? this.options.config.local.port
    if (!Number.isInteger(localPort) || localPort < 1 || localPort > 65_535) {
      this.failForward(record, runtime, `The hub local port ${String(localPort)} is invalid.`)
      return Promise.resolve(false)
    }
    const target = validateSshLinkCreate(linkFieldsFromStored(record)).target
    const args = buildForwardArgs(target, record.remotePort, localPort)
    const generation = runtime.generation + 1
    runtime.generation = generation
    runtime.lastStderr = []
    runtime.closing = false

    const pending: {
      forward?: RunningForward
      exit?: SshForwardExit
      ready: boolean
    } = { ready: false }
    let handle: SshForwardProcess
    try {
      handle = this.spawnForwardProcess({
        args,
        onLine: (line, stream) => {
          if (runtime.generation !== generation) return
          const isStderr = (stream ?? 'stdout') === 'stderr'
          if (!isStderr && line.trim() === FORWARD_READY_MARKER) {
            if (!pending.forward) {
              pending.ready = true
              return
            }
            this.markForwardReady(runtime, pending.forward)
            return
          }
          const text = clipLogLine(line)
          if (!text) return
          runtime.logs.add(this.iso(), text, 'link')
          if (isStderr) {
            runtime.lastStderr.push(text)
            if (runtime.lastStderr.length > MAX_STDERR_LINES) runtime.lastStderr.shift()
          }
        },
        onExit: (result) => {
          if (!pending.forward) {
            pending.exit = result
            return
          }
          this.handleForwardExit(record, runtime, pending.forward, result)
        },
      })
    } catch (cause) {
      this.failForward(record, runtime, errorMessage(cause))
      return Promise.resolve(false)
    }

    if (pending.exit) {
      this.failForward(record, runtime, describeExit(pending.exit, runtime.lastStderr))
      return Promise.resolve(false)
    }

    const forward: RunningForward = {
      generation,
      handle,
      ready: false,
      readySettled: false,
      readyWaiters: [],
      exited: false,
      exitWaiters: [],
    }
    pending.forward = forward
    runtime.process = forward
    runtime.reachable = false
    runtime.forwardError = undefined
    if (pending.ready) {
      this.markForwardReady(runtime, forward)
      return Promise.resolve(true)
    }
    this.scheduleForwardReadyTimeout(record, runtime, forward)
    return this.waitForForwardReady(forward)
  }

  private waitForForwardReady(forward: RunningForward): Promise<boolean> {
    if (forward.readySettled) return Promise.resolve(forward.ready)
    return new Promise((resolve) => {
      forward.readyWaiters.push(resolve)
    })
  }

  private markForwardReady(runtime: LinkRuntime, forward: RunningForward): void {
    if (forward.readySettled || forward.exited) return
    if (runtime.process !== forward || runtime.generation !== forward.generation) return
    runtime.reachable = true
    runtime.forwardError = undefined
    this.settleForwardReady(forward, true)
  }

  private settleForwardReady(forward: RunningForward, ready: boolean): void {
    if (forward.readySettled) return
    forward.readySettled = true
    forward.ready = ready
    if (forward.readyTimer) {
      clearTimeout(forward.readyTimer)
      forward.readyTimer = undefined
    }
    const waiters = forward.readyWaiters.splice(0)
    for (const resolve of waiters) resolve(ready)
  }

  private scheduleForwardReadyTimeout(
    record: StoredSshLink,
    runtime: LinkRuntime,
    forward: RunningForward
  ): void {
    const timeoutMs = this.options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS
    const timer = setTimeout(() => {
      forward.readyTimer = undefined
      this.handleForwardReadyTimeout(record, runtime, forward, timeoutMs)
    }, timeoutMs)
    timer.unref?.()
    forward.readyTimer = timer
  }

  private handleForwardReadyTimeout(
    record: StoredSshLink,
    runtime: LinkRuntime,
    forward: RunningForward,
    timeoutMs: number
  ): void {
    if (forward.readySettled || forward.exited) return
    if (runtime.process !== forward || runtime.generation !== forward.generation) return
    const label = record.alias ?? record.hostname ?? record.name
    const message = clip(`The SSH forward to ${label} did not become ready within ${timeoutMs}ms.`)
    runtime.forwardError = message
    runtime.reachable = false
    runtime.logs.add(this.iso(), message, 'link')
    this.settleForwardReady(forward, false)
    runtime.closing = true
    try {
      forward.handle.kill('SIGTERM')
    } catch {
      // The child may already be gone.
    }
    if (runtime.process === forward && !forward.exited) {
      // Detach a stubborn child so retries are not blocked behind its exit.
      runtime.process = undefined
      runtime.closing = false
      const grace = Math.min(this.options.killGraceMs ?? DEFAULT_KILL_GRACE_MS, 500)
      const killTimer = setTimeout(() => {
        if (forward.exited) return
        try {
          forward.handle.kill('SIGKILL')
        } catch {
          // The child may have exited between the timeout and SIGKILL.
        }
      }, grace)
      killTimer.unref?.()
    }
    runtime.retryAttempt += 1
    if (record.desired === 'up' && !this.closed) {
      this.scheduleRetry(record.id, runtime)
    }
  }

  private handleForwardExit(
    record: StoredSshLink,
    runtime: LinkRuntime,
    forward: RunningForward,
    result: SshForwardExit
  ): void {
    if (forward.exited) return
    forward.exited = true
    const waiters = forward.exitWaiters.splice(0)
    for (const resolve of waiters) resolve()
    this.settleForwardReady(forward, false)
    const isCurrent = runtime.process === forward && runtime.generation === forward.generation
    if (isCurrent) runtime.process = undefined
    const wasClosing = isCurrent && runtime.closing
    if (isCurrent) runtime.closing = false
    if (!isCurrent) return
    runtime.reachable = false
    if (wasClosing) return
    const message = clip(describeExit(result, runtime.lastStderr))
    runtime.forwardError = message
    runtime.logs.add(this.iso(), message, 'link')
    runtime.retryAttempt += 1
    if (record.desired === 'up' && !this.closed) {
      this.scheduleRetry(record.id, runtime)
    }
  }

  private failForward(record: StoredSshLink, runtime: LinkRuntime, message: string): void {
    const text = clip(message)
    runtime.process = undefined
    runtime.reachable = false
    runtime.forwardError = text
    runtime.logs.add(this.iso(), text, 'link')
    runtime.retryAttempt += 1
    if (record.desired === 'up' && !this.closed) {
      this.scheduleRetry(record.id, runtime)
    }
  }

  private scheduleRetry(recordId: string, runtime: LinkRuntime): void {
    if (runtime.retryTimer || this.closed || this.paused) return
    const base = this.options.retryBaseMs ?? DEFAULT_RETRY_BASE_MS
    const max = this.options.retryMaxMs ?? DEFAULT_RETRY_MAX_MS
    const delay = Math.min(base * 2 ** Math.max(0, runtime.retryAttempt - 1), max)
    runtime.retryTimer = setTimeout(() => {
      runtime.retryTimer = undefined
      if (this.closed || this.paused) return
      const record = this.records.get(recordId)
      const current = this.runtimes.get(recordId)
      if (!record || !current || record.desired !== 'up' || current.process) return
      void this.startForward(record, current).catch(() => false)
    }, delay)
    runtime.retryTimer.unref?.()
  }

  private clearRetry(runtime: LinkRuntime): void {
    if (!runtime.retryTimer) return
    clearTimeout(runtime.retryTimer)
    runtime.retryTimer = undefined
  }

  private async terminateForward(runtime: LinkRuntime): Promise<void> {
    const forward = runtime.process
    if (!forward) {
      runtime.reachable = false
      return
    }
    runtime.closing = true
    runtime.reachable = false
    this.settleForwardReady(forward, false)
    const wait = (timeoutMs: number): Promise<boolean> =>
      new Promise((resolve) => {
        if (forward.exited) {
          resolve(true)
          return
        }
        const timer = setTimeout(() => {
          resolve(forward.exited)
        }, timeoutMs)
        timer.unref?.()
        forward.exitWaiters.push(() => {
          clearTimeout(timer)
          resolve(true)
        })
      })
    try {
      forward.handle.kill('SIGTERM')
    } catch {
      // Fall through to SIGKILL and the grace timeout.
    }
    const grace = this.options.killGraceMs ?? DEFAULT_KILL_GRACE_MS
    let exited = await wait(grace)
    if (!exited) {
      try {
        forward.handle.kill('SIGKILL')
      } catch {
        // The process may have gone away between SIGTERM and SIGKILL.
      }
      exited = await wait(Math.min(500, grace))
    }
    runtime.closing = false
    if (runtime.process === forward) runtime.process = undefined
    runtime.reachable = false
    if (!exited) runtime.forwardError = 'The SSH forward did not exit after termination.'
  }

  private createRuntime(record: StoredSshLink): LinkRuntime {
    return {
      generation: 0,
      closing: false,
      reachable: false,
      retryAttempt: 0,
      lastStderr: [],
      since: record.createdAt,
      logs: new LinkLogRing(this.options.logMaxEntries),
      adapters: new Map(),
      adapterLogs: new Map(),
    }
  }

  private runtime(id: string): LinkRuntime {
    const existing = this.runtimes.get(id)
    if (existing) return existing
    const record = this.requireRecord(id)
    const runtime = this.createRuntime(record)
    this.runtimes.set(id, runtime)
    return runtime
  }

  private requireRecord(idValue: string): StoredSshLink {
    const id = validateLinkId(idValue)
    const record = this.records.get(id)
    if (!record) {
      throw new PanelControlError(404, 'ssh_link_not_found', 'That SSH host link no longer exists')
    }
    return record
  }

  private assertUnique(targetKey: string, ignoreId?: string): void {
    for (const record of this.records.values()) {
      if (record.id === ignoreId) continue
      const fields = validateSshLinkCreate(linkFieldsFromStored(record))
      if (fields.target.targetKey === targetKey) {
        throw new PanelControlError(
          409,
          'ssh_link_exists',
          'An SSH host link already forwards this host.'
        )
      }
    }
  }

  private attachedConnections(record: StoredSshLink): SshLinkConnection[] {
    const fingerprints = new Set(record.adapterFingerprints)
    if (fingerprints.size === 0) return []
    const seen = new Set<string>()
    const attached: SshLinkConnection[] = []
    for (const connection of this.options.connections()) {
      const matches =
        (connection.fingerprint !== undefined && fingerprints.has(connection.fingerprint)) ||
        (connection.fingerprints?.some((entry) => fingerprints.has(entry)) ?? false)
      if (!matches) continue
      const id = this.connectionId(connection)
      if (seen.has(id)) continue
      seen.add(id)
      attached.push(connection)
    }
    return attached
  }

  private requireConnection(record: StoredSshLink, harnessId: string): SshLinkConnection {
    if (typeof harnessId !== 'string' || !harnessId || harnessId.length > 256) {
      throw new PanelControlError(400, 'invalid_harness_id', 'The adapter id is invalid')
    }
    const connection = this.attachedConnections(record).find(
      (candidate) => this.connectionId(candidate) === harnessId || candidate.id === harnessId
    )
    if (!connection) {
      throw new PanelControlError(
        404,
        'adapter_not_found',
        'That adapter is not attached to this SSH link.'
      )
    }
    return connection
  }

  private connectionId(connection: SshLinkConnection): string {
    return connection.harnessId ?? connection.id
  }

  private adapterState(runtime: LinkRuntime, connection: SshLinkConnection): AdapterRuntime {
    const id = this.connectionId(connection)
    let state = runtime.adapters.get(id)
    if (!state) {
      state = {}
      runtime.adapters.set(id, state)
    }
    return state
  }

  private panelAdapter(runtime: LinkRuntime, connection: SshLinkConnection): PanelSshLinkAdapter {
    const harnessId = this.connectionId(connection)
    const state = runtime.adapters.get(harnessId)
    let adapterState: PanelSshLinkAdapterState
    if (state?.phase) adapterState = state.phase
    else if (state?.error) adapterState = 'error'
    else if (state?.remoteRunning === true && connection.online) adapterState = 'running'
    else if (
      state?.remoteRunning === undefined &&
      connection.online &&
      runtime.process &&
      runtime.reachable
    ) {
      // The adapter reconnected on its own after a hub restart or link
      // reconnect, so an authenticated connection is enough to know it runs.
      adapterState = 'running'
    } else adapterState = 'stopped'
    return {
      harnessId,
      kind: connection.kind,
      label: connection.label,
      state: adapterState,
      online: connection.online,
      ...(state?.error ? { error: clip(state.error) } : {}),
    }
  }

  private panelLink(record: StoredSshLink, runtime: LinkRuntime): PanelSshLink {
    const adapters = this.attachedConnections(record).map((connection) =>
      this.panelAdapter(runtime, connection)
    )
    const reachable = record.desired === 'up' && Boolean(runtime.process) && runtime.reachable
    let state: PanelSshLinkState
    if (record.desired !== 'up') state = 'stopped'
    else if (runtime.forwardError) state = 'error'
    else if (reachable) {
      if (adapters.some((adapter) => adapter.state === 'running' && adapter.online)) {
        state = 'running'
      } else state = 'open'
    } else if (runtime.process) state = 'connecting'
    else state = 'error'

    if (runtime.lastState !== state) {
      runtime.lastState = state
      runtime.since = this.iso()
    }
    let error: string | undefined
    if (state !== 'connecting') {
      error = runtime.forwardError ?? runtime.actionError ?? runtime.logError
      if (state === 'error' && !error) error = 'The SSH forward is not running.'
    }

    return {
      id: record.id,
      name: record.name,
      ...(record.alias ? { alias: record.alias } : {}),
      ...(record.hostname ? { hostname: record.hostname } : {}),
      ...(record.user ? { user: record.user } : {}),
      ...(record.port !== undefined ? { port: record.port } : {}),
      remotePort: record.remotePort,
      desired: record.desired,
      state,
      reachable,
      ...(error ? { error: clip(error) } : {}),
      since: runtime.since,
      adapters,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    }
  }

  private persist(): void {
    this.store.save([...this.records.values()])
  }

  private iso(): string {
    return new Date(this.now()).toISOString()
  }
}

function defaultSpawner(input: SshForwardSpawnInput): SshForwardProcess {
  const child = spawn('ssh', input.args, {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let finished = false
  const finish = (result: SshForwardExit): void => {
    if (finished) return
    finished = true
    try {
      child.stdin?.destroy()
    } catch {
      // The stdin pipe may already be closed.
    }
    input.onExit(result)
  }
  child.stdin?.on('error', () => undefined)
  attachLines(child.stdout, (line) => input.onLine(line, 'stdout'))
  attachLines(child.stderr, (line) => input.onLine(line, 'stderr'))
  child.once('error', (cause) => {
    finish({ code: null, signal: null, error: cause.message })
  })
  child.once('exit', (code, signal) => {
    finish({ code, signal })
  })
  return {
    ...(child.pid !== undefined ? { pid: child.pid } : {}),
    kill: (signal) => {
      try {
        child.kill(signal ?? 'SIGTERM')
      } catch {
        // The child is already gone.
      }
    },
  }
}

function attachLines(stream: NodeJS.ReadableStream | null, onLine: (line: string) => void): void {
  if (!stream) return
  let buffered = ''
  stream.on('data', (chunk: Buffer | string) => {
    buffered += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
    let newline = buffered.indexOf('\n')
    while (newline >= 0) {
      const line = buffered.slice(0, newline)
      buffered = buffered.slice(newline + 1)
      onLine(line)
      newline = buffered.indexOf('\n')
    }
    if (buffered.length > 32_768) {
      onLine(buffered)
      buffered = ''
    }
  })
  stream.on('end', () => {
    if (buffered) onLine(buffered)
    buffered = ''
  })
}

function defaultCommandRunner(
  args: string[],
  options: { timeoutMs: number }
): Promise<SshCommandResult> {
  return new Promise((resolve) => {
    const child = execFile(
      'ssh',
      args,
      {
        timeout: options.timeoutMs,
        maxBuffer: MAX_COMMAND_OUTPUT,
        encoding: 'utf8',
        windowsHide: true,
      },
      (cause, stdout, stderr) => {
        if (!cause) {
          resolve({ stdout, stderr, exitCode: 0 })
          return
        }
        const record = cause as NodeJS.ErrnoException & {
          killed?: boolean
          signal?: NodeJS.Signals | null
        }
        const exitCode = typeof record.code === 'number' ? record.code : null
        resolve({
          stdout: typeof stdout === 'string' ? stdout : '',
          stderr: typeof stderr === 'string' ? stderr : '',
          exitCode,
          ...(record.killed === true || record.signal !== undefined
            ? { timedOut: record.killed === true }
            : {}),
          ...(typeof record.code === 'string' ? { error: record.message } : {}),
          ...(record.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
            ? { error: 'The SSH command output exceeded the limit.' }
            : {}),
        })
      }
    )
    child.on('error', () => undefined)
  })
}

function commandFailure(result: SshCommandResult): string | undefined {
  if (result.error) return clip(result.error)
  if (result.timedOut) return 'The SSH command timed out.'
  if (result.exitCode !== 0 && result.exitCode !== null) {
    const detail = firstNonEmptyLine(result.stderr) ?? firstNonEmptyLine(result.stdout)
    return clip(detail ?? `The SSH command exited with code ${result.exitCode}.`)
  }
  return undefined
}

function parseActionReport(
  stdout: string,
  kind: string
): { running?: boolean; error?: string } | string {
  const value = parseJsonObject(stdout)
  if (typeof value === 'string') return `The adapter status was not valid JSON: ${value}`
  if (typeof value.kind === 'string' && value.kind !== kind) {
    return `The SSH host reported a different adapter (${value.kind}).`
  }
  if (typeof value.running !== 'boolean') {
    return 'The adapter status did not include a running flag.'
  }
  if (value.error !== undefined && typeof value.error !== 'string') {
    return 'The adapter status included an invalid error.'
  }
  return {
    running: value.running,
    ...(typeof value.error === 'string' ? { error: value.error } : {}),
  }
}

function parseLogsReport(
  stdout: string,
  kind: string
): { lines: string[]; error?: string } | string {
  const value = parseJsonObject(stdout)
  if (typeof value === 'string') return `The adapter log result was not valid JSON: ${value}`
  if (typeof value.kind === 'string' && value.kind !== kind) {
    return `The SSH host reported a different adapter (${value.kind}).`
  }
  if (!Array.isArray(value.lines) || value.lines.some((line) => typeof line !== 'string')) {
    return 'The adapter log result did not include a line list.'
  }
  if (value.error !== undefined && typeof value.error !== 'string') {
    return 'The adapter log result included an invalid error.'
  }
  const lines = (value.lines as string[]).slice(-ADAPTER_LOG_MAX_LINES)
  return {
    lines,
    ...(typeof value.error === 'string' ? { error: value.error } : {}),
  }
}

function parseJsonObject(stdout: string): Record<string, unknown> | string {
  const trimmed = stdout.trim()
  if (!trimmed) return 'The SSH command printed no JSON.'
  const candidates = [trimmed]
  const first = trimmed.indexOf('{')
  const last = trimmed.lastIndexOf('}')
  if (first > 0 && last > first) candidates.push(trimmed.slice(first, last + 1))
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate)
      if (isRecord(parsed)) return parsed
    } catch {
      // Try the next bounded candidate.
    }
  }
  return clip(firstNonEmptyLine(trimmed) ?? 'Invalid JSON')
}

function describeExit(result: SshForwardExit, stderrLines: readonly string[]): string {
  if (result.error) return result.error
  const stderr = stderrLines.length > 0 ? stderrLines.join(' ') : undefined
  if (stderr) return stderr
  if (result.signal) return `The SSH forward was terminated (${result.signal}).`
  if (result.code !== null) return `The SSH forward exited with code ${result.code}.`
  return 'The SSH forward exited unexpectedly.'
}

function normalizeLogLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LOG_LIMIT
  if (!Number.isInteger(value) || value < 1) {
    throw new PanelControlError(400, 'invalid_query', 'Limit must be between 1 and 500')
  }
  return Math.min(value, MAX_LOG_LIMIT)
}

function firstNonEmptyLine(value: string): string | undefined {
  for (const line of value.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed) return trimmed
  }
  return undefined
}

function clip(value: string, max = MAX_ERROR_LENGTH): string {
  const normalized = value.replace(/\s+/g, ' ').trim()
  if (normalized.length <= max) return normalized
  return `${normalized.slice(0, max - 1)}…`
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
