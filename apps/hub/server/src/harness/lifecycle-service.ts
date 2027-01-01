import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Composition } from '@clara/service-control'
import { compositionPath, parseComposition } from '@clara/service-control'
import type { PanelHarness, PanelHarnessLifecycle } from '@clara/shared-types'
import type { HostActionService } from '../host/actions.ts'
import type { ClaraDatabase } from '../store/database.ts'
import {
  ADAPTER_START_TIMEOUT_MS,
  ADAPTER_STOP_TIMEOUT_MS,
  evaluateAdapterLifecycle,
  lifecycleTarget,
  settleAdapterLifecycle,
  type AdapterLifecycleObservation,
  type AdapterLifecycleRecord,
} from './lifecycle.ts'
import { AdapterLifecycleStore } from './lifecycle-store.ts'
import type { HarnessManager } from './manager.ts'
import type { HarnessConnection } from './types.ts'

export type AdapterLifecycleAction = 'start' | 'stop'

export function startAdapterLifecycle(
  options: Omit<AdapterLifecycleOptions, 'store'> & { database: ClaraDatabase; configDir?: string }
): AdapterLifecycleService {
  const composition =
    options.composition ??
    (options.configDir ? readLocalAdapterComposition(options.configDir) : undefined)
  const service = new AdapterLifecycleService({
    ...options,
    ...(composition ? { composition } : {}),
    store: new AdapterLifecycleStore(options.database),
  })
  if (options.hostActions) options.hostActions.adapterLifecycle = service
  service.start()
  return service
}

/** Existing local launch intent, before the hub had lifecycle records. */
export type AdapterLifecycleComposition = Pick<Composition, 'adapters'>

/**
 * Read the local supervisor's desired state without treating a missing or
 * corrupt file as every adapter being intentionally stopped.
 */
export function readLocalAdapterComposition(
  configDir: string,
  env: NodeJS.ProcessEnv = process.env
): AdapterLifecycleComposition | undefined {
  try {
    const parsed = parseComposition(
      JSON.parse(readFileSync(compositionPath({ configDir }, env), 'utf8')) as unknown
    )
    return parsed ? { adapters: parsed.adapters } : undefined
  } catch {
    return undefined
  }
}

export type AdapterLifecycleOptions = {
  store: AdapterLifecycleStore
  harness: HarnessManager
  composition?: AdapterLifecycleComposition
  hostActions?: Pick<HostActionService, 'adapterAction' | 'adapterLifecycle'>
  execute?: (kind: string, action: AdapterLifecycleAction) => Promise<void>
  clock?: () => number
  intervalMs?: number
  startTimeoutMs?: number
  stopTimeoutMs?: number
  log?: (message: string, detail?: unknown) => void
}

/**
 * Owns requested adapter lifecycle for hub-local adapters. Commands are
 * accepted immediately; connection events and deadlines decide whether the
 * goal was reached. A periodic sweep also handles hub restarts and late work.
 */
export class AdapterLifecycleService {
  private readonly store: AdapterLifecycleStore
  private readonly harness: HarnessManager
  private readonly execute?: (kind: string, action: AdapterLifecycleAction) => Promise<void>
  private readonly clock: () => number
  private readonly intervalMs: number
  private readonly startTimeoutMs: number
  private readonly stopTimeoutMs: number
  private readonly composition?: AdapterLifecycleComposition
  private readonly signatures = new Map<string, string>()
  private timer?: ReturnType<typeof setInterval>
  private unsubscribe?: () => void
  private started = false
  private readonly log?: (message: string, detail?: unknown) => void

  constructor(options: AdapterLifecycleOptions) {
    this.store = options.store
    this.harness = options.harness
    this.clock = options.clock ?? Date.now
    this.intervalMs = options.intervalMs ?? 1_000
    this.startTimeoutMs = options.startTimeoutMs ?? ADAPTER_START_TIMEOUT_MS
    this.stopTimeoutMs = options.stopTimeoutMs ?? ADAPTER_STOP_TIMEOUT_MS
    this.composition = options.composition
    this.log = options.log
    if (options.execute) this.execute = options.execute
    else if (options.hostActions) {
      this.execute = (kind, action) =>
        options.hostActions!.adapterAction(kind, action).then(() => undefined)
    }
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.seedFromComposition()
    this.unsubscribe = this.harness.subscribe(() => this.reconcile(false))
    this.reconcile(true)
    for (const record of this.store.list()) {
      if (record.dispatch === 'pending') this.dispatch(record)
    }
    this.timer = setInterval(() => this.reconcile(true), this.intervalMs)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.started = false
  }

  /**
   * Adopt the supervisor's pre-existing Start/Stop choices once. Without this,
   * adapters stopped before lifecycle records existed would stay outside the
   * model and raise the old offline warnings on boot.
   */
  private seedFromComposition(): void {
    if (!this.composition) return
    const now = this.clock()
    for (const [kind, running] of Object.entries(this.composition.adapters)) {
      const target = lifecycleTarget(kind)
      if (this.store.get(target)) continue
      const phase = running ? 'starting' : 'stopping'
      const timeout = running ? this.startTimeoutMs : this.stopTimeoutMs
      this.store.put({
        target,
        desired: running ? 'running' : 'stopped',
        phase,
        requestedAt: now,
        deadlineAt: now + timeout,
        dispatch: 'none',
        updatedAt: now,
      })
    }
  }

  /** Record Start or Stop and optionally dispatch the host command. */
  request(kind: string, action: AdapterLifecycleAction): PanelHarnessLifecycle | undefined {
    const now = this.clock()
    const target = lifecycleTarget(kind)
    const observation = this.observe(kind)
    const desired = action === 'start' ? 'running' : 'stopped'
    const achieved = action === 'start' ? observation.online : !observation.online
    const phase = achieved ? 'idle' : action === 'start' ? 'starting' : 'stopping'
    const timeout = action === 'start' ? this.startTimeoutMs : this.stopTimeoutMs
    const record: AdapterLifecycleRecord = {
      target,
      desired,
      phase,
      attemptID: randomUUID(),
      requestedAt: now,
      ...(phase === 'idle' ? {} : { deadlineAt: now + timeout }),
      dispatch: this.execute ? 'pending' : 'none',
      updatedAt: now,
    }
    this.store.put(record)
    this.signatures.set(target, this.signature(record, now))
    if (this.execute) this.dispatch(record)
    this.harness.refresh()
    return evaluateAdapterLifecycle(record, observation, now)
  }

  /**
   * Attach lifecycle to a connection for panel and status projections. Only
   * adapters the hub can control on its own host are given requested state.
   */
  view(
    connection: Pick<PanelHarness, 'kind' | 'online' | 'transport' | 'harnessReachable' | 'host'>
  ): PanelHarnessLifecycle | undefined {
    if (!isHubLocalAdapter(connection)) return undefined
    const record = this.store.get(lifecycleTarget(connection.kind))
    if (!record) return undefined
    const settled = settleAdapterLifecycle(
      record,
      this.observationFor(connection.kind),
      this.clock()
    )
    return evaluateAdapterLifecycle(settled, this.observationFor(connection.kind), this.clock())
  }

  /** Current lifecycle for one kind, including a target with no connection yet. */
  statusForKind(kind: string): PanelHarnessLifecycle | undefined {
    const record = this.store.get(lifecycleTarget(kind))
    if (!record) return undefined
    const now = this.clock()
    const settled = settleAdapterLifecycle(record, this.observe(kind), now)
    return evaluateAdapterLifecycle(settled, this.observe(kind), now)
  }

  private async dispatch(record: AdapterLifecycleRecord): Promise<void> {
    if (!this.execute) return
    const { target, attemptID } = record
    if (!attemptID) return
    const kind = target.slice('local:'.length)
    const action: AdapterLifecycleAction = record.desired === 'running' ? 'start' : 'stop'
    try {
      await this.execute(kind, action)
      const current = this.store.get(target)
      if (current?.attemptID !== attemptID || current.dispatch !== 'pending') return
      this.store.put({ ...current, dispatch: 'sent', updatedAt: this.clock() })
    } catch (cause) {
      const current = this.store.get(target)
      if (current?.attemptID !== attemptID) return
      const observation = this.observe(kind)
      const achieved = current.desired === 'running' ? observation.online : !observation.online
      if (achieved) return
      const now = this.clock()
      const failed: AdapterLifecycleRecord = {
        ...current,
        dispatch: 'failed',
        error: action === 'start' ? 'start_failed' : 'stop_failed',
        errorMessage: message(cause),
        errorAt: now,
        updatedAt: now,
      }
      this.store.put(failed)
      this.signatures.set(target, this.signature(failed, now))
      this.log?.(`adapter ${kind} ${action} command failed`, cause)
      this.harness.refresh()
    }
  }

  /**
   * Persist settled transitions and announce deadline changes. Connection
   * events settle immediately; the sweep catches elapsed deadlines and any
   * transition whose event arrived while the hub was unavailable.
   */
  private reconcile(announce: boolean): void {
    const now = this.clock()
    for (const record of this.store.list()) {
      const kind = record.target.slice('local:'.length)
      const observation = this.observe(kind)
      const settled = settleAdapterLifecycle(record, observation, now)
      if (settled !== record) this.store.put(settled)
      const signature = this.signature(settled, now)
      const changed = this.signatures.get(record.target) !== signature
      this.signatures.set(record.target, signature)
      if (announce && changed) this.harness.refresh()
    }
  }

  private observe(kind: string): AdapterLifecycleObservation {
    const connections = this.harness
      .list()
      .filter((connection) => connection.kind === kind && isHubLocalAdapter(connection))
    const online = connections.filter((connection) => connection.online)
    return {
      online: online.length > 0,
      ...(online.some((connection) => connection.harnessReachable === false)
        ? { harnessReachable: false }
        : {}),
    }
  }

  private observationFor(kind: string): AdapterLifecycleObservation {
    return this.observe(kind)
  }

  private signature(record: AdapterLifecycleRecord, now: number): string {
    const view = evaluateAdapterLifecycle(record, this.observeKind(record.target), now)
    return `${view.state}:${view.reason ?? ''}:${record.phase}:${record.attemptID ?? ''}`
  }

  private observeKind(target: string): AdapterLifecycleObservation {
    return this.observe(target.slice('local:'.length))
  }
}

/**
 * A local transport is also used by adapters in hub-hosted containers and by
 * other machines reaching the hub directly. Only an adapter installed on the
 * hub host itself shares the local supervisor's Start/Stop choice.
 */
function isHubLocalAdapter(connection: Pick<HarnessConnection, 'host' | 'transport'>): boolean {
  return connection.transport === 'local' && connection.host?.installMethod === 'local'
}

function message(cause: unknown): string {
  const text = cause instanceof Error ? cause.message : String(cause)
  return text.slice(0, 500)
}
