import type { ClaraThread } from '@clara/api-contract'
import { HarnessClient, isHarnessProtocolOutdated } from '@clara/harness-protocol'
import type { HarnessInfo } from '@clara/harness-protocol'
import { createLogger } from '@clara/logging'
import type {
  AdapterEnrollAction,
  AdapterHostIdentity,
  HarnessInstallMethod,
  HostResourceMetrics,
  PanelTransport,
} from '@clara/shared-types'
import type { SpaceStore } from '../spaces/store.ts'
import type { HarnessMetadataStore, OverlaidThread, ThreadHomeHint } from './metadata.ts'
import type { EnrollAdapterInput, EnrollAdapterResult, HarnessStore } from './store.ts'
import {
  HarnessOfflineError,
  type HarnessConnection,
  type HarnessPairing,
  type HarnessProbe,
  type HarnessReachability,
  type HarnessRequestInput,
  type HarnessTransport,
} from './types.ts'

export type HarnessChangeListener = () => void | Promise<void>

const logger = createLogger('hub')

/** Harness reachability is independent of adapter liveness. */
const REACHABILITY_INTERVAL_MS = 15_000
const REACHABILITY_CONCURRENCY = 4
const REACHABILITY_TIMEOUT_MS = 2_000

/**
 * The outcome of asking one adapter for a host sample. `unsupported` is stable
 * for the life of that adapter session, so the panel can stop asking until the
 * adapter reconnects.
 */
export type HarnessHostResources =
  | { state: 'ok'; metrics: HostResourceMetrics }
  | { state: 'unsupported' }
  | { state: 'unavailable' }

type Fetch = (request: Request) => Promise<Response>

export class HarnessManager {
  private readonly store: HarnessStore
  readonly metadata: HarnessMetadataStore
  readonly spaces: SpaceStore
  private readonly listeners = new Set<HarnessChangeListener>()
  private readonly live = new Map<string, Fetch>()
  private readonly liveEpochs = new Map<string, number>()
  /** Last harness health result per harness, overlaid onto `list` output. */
  private readonly reachability = new Map<string, HarnessReachability>()
  /** Harness probes currently in flight, so a periodic probe cannot stack. */
  private readonly probing = new Set<string>()
  private reachabilityTimer?: ReturnType<typeof setInterval>
  /** Last outdated protocol version logged per harness, so reconnects stay quiet. */
  private readonly protocolWarnings = new Map<string, string>()
  private readonly log?: (message: string, detail?: unknown) => void
  private error?: string
  private generationValue = 0
  private closed = false

  constructor(
    store: HarnessStore,
    metadata: HarnessMetadataStore,
    spaces: SpaceStore,
    log?: (message: string, detail?: unknown) => void
  ) {
    this.store = store
    this.metadata = metadata
    this.spaces = spaces
    this.log = log
  }

  get configured(): boolean {
    return this.store.list().length > 0
  }

  get generation(): number {
    return this.generationValue
  }

  get lastError(): string | undefined {
    return this.error
  }

  list(): HarnessConnection[] {
    return this.store.list().map((connection) => this.withReachability(connection))
  }

  /** Include forgotten connections for the panel table. */
  listAll(): HarnessConnection[] {
    return this.store.listAll().map((connection) => this.withReachability(connection))
  }

  async load(): Promise<void> {
    this.store.resetOnline()
    this.reachability.clear()
    this.bump()
  }

  /**
   * Probe one adapter's harness through `/harness/v1/health`. Only a valid
   * health object with a boolean `ok` may record reachability. A 404, an
   * invalid shape, a non-2xx adapter response, or a failed request all clear
   * the entry to unknown; they never mark the harness unreachable and never
   * fall back to `/info`. An offline adapter has no state to update, so this
   * returns `undefined` without marking anything.
   */
  async probeHarnessReachability(
    harnessId: string,
    timeoutMs = REACHABILITY_TIMEOUT_MS
  ): Promise<HarnessReachability | undefined> {
    const fetch = this.live.get(harnessId)
    if (!fetch) return undefined
    if (this.probing.has(harnessId)) return this.reachability.get(harnessId)
    this.probing.add(harnessId)

    const controller = new AbortController()
    try {
      const response = await withTimeout(
        fetch(
          new Request('http://adapter/harness/v1/health', {
            signal: controller.signal,
          })
        ),
        timeoutMs,
        () => controller.abort(timeoutError(timeoutMs))
      )
      if (this.live.get(harnessId) !== fetch) return this.reachability.get(harnessId)

      if (!response.ok) {
        await cancelBody(response)
        await this.clearReachability(harnessId)
        return undefined
      }

      const health = (await response.json()) as {
        ok?: unknown
        version?: unknown
        status?: unknown
        latencyMs?: unknown
        code?: unknown
        message?: unknown
      }
      if (typeof health.ok !== 'boolean') {
        await this.clearReachability(harnessId)
        return undefined
      }
      if (!health.ok && health.code === 'unsupported') {
        await this.clearReachability(harnessId)
        return undefined
      }
      return await this.recordReachability(harnessId, {
        reachable: health.ok,
        code:
          typeof health.code === 'string'
            ? (health.code as HarnessReachability['code'])
            : health.ok
              ? 'ok'
              : 'http',
        ...(typeof health.message === 'string' ? { message: health.message } : {}),
        ...(typeof health.version === 'string' ? { version: health.version } : {}),
        checkedAt: Date.now(),
      })
    } catch {
      if (this.live.get(harnessId) !== fetch) return this.reachability.get(harnessId)
      await this.clearReachability(harnessId)
      return undefined
    } finally {
      this.probing.delete(harnessId)
    }
  }

  private withReachability(connection: HarnessConnection): HarnessConnection {
    const state = this.reachability.get(connection.harnessId)
    if (!state) return connection
    return {
      ...connection,
      harnessReachable: state.reachable,
      ...(state.message ? { harnessError: state.message } : {}),
      harnessCheckedAt: state.checkedAt,
    }
  }

  /**
   * Store one probe result. Only a change in reachability bumps the generation
   * and notifies listeners, so a stable harness does not churn the panel or
   * restart the event hub every 15 seconds.
   */
  private async recordReachability(
    harnessId: string,
    next: HarnessReachability
  ): Promise<HarnessReachability> {
    const previous = this.reachability.get(harnessId)
    this.reachability.set(harnessId, next)
    if (previous?.reachable === next.reachable || this.closed) return next

    if (!next.reachable) {
      this.logReachability(harnessId, next)
    } else if (previous) {
      this.logReachability(harnessId, next)
    }
    this.bump()
    await this.notify()
    return next
  }

  /**
   * Return one harness to the unknown state. An adapter that cannot answer the
   * health route is not the same as a harness that reported itself down, so the
   * entry is dropped (which also lets the event hub stream again) rather than
   * recorded as unreachable.
   */
  private async clearReachability(harnessId: string): Promise<void> {
    if (!this.reachability.delete(harnessId) || this.closed) return
    this.bump()
    await this.notify()
  }

  private logReachability(harnessId: string, state: HarnessReachability): void {
    const connection = this.connection(harnessId)
    if (!connection) return
    const target = `(${connection.kind}, ${connection.label})`
    if (!state.reachable) {
      const message = `harness unreachable ${target}: ${state.message ?? state.code}`
      if (this.log) this.log(message)
      else logger.warn(message)
      return
    }
    const message = `harness reachable again ${target}: ${state.version ?? 'ok'}`
    if (this.log) this.log(message)
    else logger.info(message)
  }

  private startReachabilityTimer(): void {
    if (this.reachabilityTimer) return
    this.reachabilityTimer = setInterval(() => {
      void this.probeOnlineHarnesses()
    }, REACHABILITY_INTERVAL_MS)
    this.reachabilityTimer.unref?.()
  }

  private stopReachabilityTimerIfIdle(): void {
    if (this.live.size > 0 || !this.reachabilityTimer) return
    clearInterval(this.reachabilityTimer)
    this.reachabilityTimer = undefined
  }

  /** Probe every online adapter, capped so many harnesses stay cheap. */
  private async probeOnlineHarnesses(): Promise<void> {
    const harnessIds = [...this.live.keys()].filter(
      (harnessId) => this.connection(harnessId)?.online === true
    )
    let index = 0
    const workers = Array.from(
      { length: Math.min(REACHABILITY_CONCURRENCY, harnessIds.length) },
      async () => {
        while (index < harnessIds.length) {
          const harnessId = harnessIds[index]
          index += 1
          if (!harnessId) return
          await this.probeHarnessReachability(harnessId).catch(() => undefined)
        }
      }
    )
    await Promise.all(workers)
  }

  async probeConnection(id: string, timeoutMs = 2_000): Promise<HarnessProbe> {
    const connection = this.store.get(id)
    if (!connection) {
      return {
        ok: false,
        latencyMs: 0,
        code: 'unconfigured',
        message: 'That harness connection no longer exists',
      }
    }
    const fetch = this.live.get(connection.harnessId)
    if (!fetch) {
      return {
        ok: false,
        latencyMs: 0,
        code: 'offline',
        message: 'The harness adapter is offline',
      }
    }

    const started = Date.now()
    const controller = new AbortController()
    try {
      const response = await withTimeout(
        fetch(
          new Request('http://adapter/harness/v1/health', {
            signal: controller.signal,
          })
        ),
        timeoutMs,
        () => controller.abort(timeoutError(timeoutMs))
      )
      const latencyMs = Date.now() - started
      if (response.status === 404) {
        // Older adapters only expose `/info`; keep probing them without
        // pretending the cached harness version proves OpenCode is reachable.
        return await this.probeInfo(fetch, timeoutMs, started)
      }
      if (!response.ok) {
        return {
          ok: false,
          status: response.status,
          latencyMs,
          code: 'http',
          message: `The adapter responded with ${response.status}`,
        }
      }
      const health = (await response.json()) as {
        ok?: unknown
        version?: unknown
        status?: unknown
        latencyMs?: unknown
        code?: unknown
        message?: unknown
      }
      if (typeof health.ok !== 'boolean') {
        return {
          ok: false,
          latencyMs,
          code: 'unsupported',
          message: 'The adapter returned an invalid health result',
        }
      }
      return {
        ok: health.ok,
        latencyMs:
          typeof health.latencyMs === 'number' && Number.isFinite(health.latencyMs)
            ? health.latencyMs
            : latencyMs,
        code: typeof health.code === 'string' ? (health.code as HarnessProbe['code']) : 'http',
        ...(typeof health.version === 'string' ? { version: health.version } : {}),
        ...(typeof health.status === 'number' ? { status: health.status } : {}),
        ...(typeof health.message === 'string' ? { message: health.message } : {}),
      }
    } catch (cause) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        code: cause instanceof Error && cause.name === 'TimeoutError' ? 'timeout' : 'unreachable',
        message: cause instanceof Error ? cause.message : String(cause),
      }
    }
  }

  private async probeInfo(fetch: Fetch, timeoutMs: number, started: number): Promise<HarnessProbe> {
    const controller = new AbortController()
    try {
      const response = await withTimeout(
        fetch(
          new Request('http://adapter/harness/v1/info', {
            signal: controller.signal,
          })
        ),
        timeoutMs,
        () => controller.abort(timeoutError(timeoutMs))
      )
      const latencyMs = Date.now() - started
      if (!response.ok) {
        return {
          ok: false,
          status: response.status,
          latencyMs,
          code: 'http',
          message: `The adapter responded with ${response.status}`,
        }
      }
      const info = (await response.json()) as {
        harness?: { version?: unknown }
      }
      return {
        ok: true,
        latencyMs,
        code: 'ok',
        ...(typeof info.harness?.version === 'string' ? { version: info.harness.version } : {}),
      }
    } catch (cause) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        code: cause instanceof Error && cause.name === 'TimeoutError' ? 'timeout' : 'unreachable',
        message: cause instanceof Error ? cause.message : String(cause),
      }
    }
  }

  /**
   * Ask one live adapter for its latest host sample. This never throws: an
   * offline adapter, a timeout, or an old adapter without the route all read as
   * unavailable or unsupported so the panel can keep rendering.
   */
  async hostResources(harnessId: string, timeoutMs = 1_500): Promise<HarnessHostResources> {
    const fetch = this.live.get(harnessId)
    if (!fetch) return { state: 'unavailable' }

    const controller = new AbortController()
    try {
      const response = await withTimeout(
        fetch(
          new Request('http://adapter/harness/v1/host', {
            signal: controller.signal,
          })
        ),
        timeoutMs,
        () => controller.abort(timeoutError(timeoutMs))
      )
      if (response.status === 404) return { state: 'unsupported' }
      if (!response.ok) return { state: 'unavailable' }
      const value = (await response.json()) as unknown
      return isHostResourceMetrics(value)
        ? { state: 'ok', metrics: value }
        : { state: 'unavailable' }
    } catch {
      return { state: 'unavailable' }
    }
  }

  /** Send a request to one paired harness. Every route names its harness. */
  async requestFor(
    harnessId: string,
    input: HarnessRequestInput,
    signal: AbortSignal
  ): Promise<Response> {
    const fetch = this.live.get(harnessId)
    if (!fetch) throw new HarnessOfflineError()
    return new HarnessClient({ fetch, baseUrl: 'http://adapter' }).request({
      ...input,
      signal,
    })
  }

  connection(harnessId: string): HarnessConnection | undefined {
    return this.list().find((connection) => connection.harnessId === harnessId)
  }

  /** Resolve the adapter credential id from a panel connection id. */
  adapterIdFor(id: string): string | undefined {
    return this.store.get(id)?.adapterId
  }

  /** True while an adapter credential is present and not revoked. */
  credentialActive(adapterId: string): boolean {
    const credential = this.store.findCredential(adapterId)
    return Boolean(credential && credential.revokedAt === undefined)
  }

  async reload(): Promise<void> {
    // The adapter owns its upstream lifecycle. A new adapter session reconnects
    // automatically; there is nothing to reload here.
  }

  async remove(id: string): Promise<void> {
    const connection = this.store.get(id)
    this.store.remove(id)
    if (connection) {
      this.live.delete(connection.harnessId)
      this.protocolWarnings.delete(connection.harnessId)
      this.reachability.delete(connection.harnessId)
    }
    this.stopReachabilityTimerIfIdle()
    this.bump()
    await this.notify()
  }

  async forget(id: string): Promise<void> {
    const connection = this.store.get(id)
    this.store.forget(id)
    if (connection) {
      this.live.delete(connection.harnessId)
      this.protocolWarnings.delete(connection.harnessId)
      this.reachability.delete(connection.harnessId)
    }
    this.stopReachabilityTimerIfIdle()
    this.bump()
    await this.notify()
  }

  async createPairing(input: {
    kind: string
    label: string
    installMethod?: HarnessInstallMethod
    transport?: HarnessTransport
  }): Promise<HarnessPairing> {
    return this.store.createPairing(input)
  }

  listPairings(): HarnessPairing[] {
    return this.store.listPairings()
  }

  async pairingToken(id: string): Promise<string | undefined> {
    return this.store.pairingToken(id)
  }

  cancelPairing(id: string): void {
    this.store.cancelPairing(id)
  }

  async enroll(input: EnrollAdapterInput): Promise<EnrollAdapterResult> {
    const result = await this.store.enroll(input)
    this.bump()
    await this.notify()
    return result
  }

  async enrollAdapter(
    action: AdapterEnrollAction,
    pairToken: string,
    transport: PanelTransport
  ): Promise<EnrollAdapterResult> {
    return this.enroll({
      pairId: action.id ?? '',
      pairToken,
      harnessId: action.harnessId,
      kind: action.kind,
      label: action.label,
      adapterId: action.credentialId,
      key: action.key,
      adapterVersion: action.adapterVersion,
      protocolVersion: action.protocolVersion,
      ...(action.harnessVersion ? { harnessVersion: action.harnessVersion } : {}),
      capabilities: action.capabilities,
      transport: transport === 'relay' ? 'relay' : 'local',
      ...(action.host ? { host: action.host } : {}),
    })
  }

  credential(adapterId: string) {
    return this.store.credential(adapterId)
  }

  /** The pairing fingerprint that enrolled a connection, when recorded. */
  pairingFingerprint(harnessId: string): string | undefined {
    return this.store.pairingFingerprint(harnessId)
  }

  /**
   * Counts adapter connections. A restarted adapter can replace its session
   * before the old one closes, so `online` alone does not show a reconnect.
   */
  liveEpoch(harnessId: string): number {
    return this.liveEpochs.get(harnessId) ?? 0
  }

  async setLive(harnessId: string, fetch: Fetch, transport: HarnessTransport): Promise<void> {
    void transport
    this.live.set(harnessId, fetch)
    this.liveEpochs.set(harnessId, this.liveEpoch(harnessId) + 1)
    this.store.setOnline(harnessId, true)
    this.bump()
    await this.notify()
    this.startReachabilityTimer()
    void this.probeHarnessReachability(harnessId).catch(() => undefined)
    void this.refreshInfo(harnessId)
  }

  /**
   * A reconnect is the only time an adapter can report a new version or
   * capability set outside enrollment. Read `/info` in the background so an
   * upgrade or a manual restart updates the panel without a new pairing.
   */
  private async refreshInfo(harnessId: string): Promise<void> {
    const fetch = this.live.get(harnessId)
    if (!fetch) return
    try {
      const info = await withTimeout(
        new HarnessClient({ fetch, baseUrl: 'http://adapter' }).info(AbortSignal.timeout(3_000)),
        3_500,
        () => {}
      )
      if (this.live.get(harnessId) !== fetch) return
      const changed = this.store.setAdapterInfo(harnessId, adapterInfo(info))
      this.warnOutdatedProtocol(harnessId)
      if (changed) {
        this.bump()
        await this.notify()
      }
    } catch {
      // An older adapter may not expose /info; enrollment data still applies.
      this.warnOutdatedProtocol(harnessId)
    }
  }

  /**
   * Log once per adapter and protocol version. A reconnect with the same
   * outdated version stays quiet; a version change logs again, and an upgraded
   * adapter clears the warning.
   */
  private warnOutdatedProtocol(harnessId: string): void {
    try {
      const connection = this.connection(harnessId)
      if (!connection) return
      if (!isHarnessProtocolOutdated(connection.protocolVersion)) {
        this.protocolWarnings.delete(harnessId)
        return
      }
      const version =
        connection.protocolVersion === undefined ? 'unknown' : String(connection.protocolVersion)
      if (this.protocolWarnings.get(harnessId) === version) return
      this.protocolWarnings.set(harnessId, version)
      logger.warn(
        `adapter ${connection.kind} reports harness protocol ${version}; update it for Clara's current contract`
      )
    } catch {
      // Status logging must never break a live adapter session or shutdown.
    }
  }

  async clearLive(harnessId: string, fetch?: Fetch): Promise<void> {
    // A late close from an old adapter session must not remove the session that
    // replaced it. Without a fetch argument the caller explicitly clears it.
    if (fetch && this.live.get(harnessId) !== fetch) return
    this.live.delete(harnessId)
    this.reachability.delete(harnessId)
    this.store.setOnline(harnessId, false)
    this.stopReachabilityTimerIfIdle()
    this.bump()
    await this.notify()
  }

  /**
   * Stop periodic harness probes on shutdown. The timer is unref'd, so this is
   * only about clearing state deterministically in tests and long-lived hubs.
   */
  close(): void {
    this.closed = true
    if (this.reachabilityTimer) clearInterval(this.reachabilityTimer)
    this.reachabilityTimer = undefined
    this.reachability.clear()
    this.probing.clear()
  }

  async setHost(harnessId: string, host: AdapterHostIdentity): Promise<void> {
    if (!this.store.setHost(harnessId, host)) return
    this.bump()
    await this.notify()
  }

  recordTest(id: string, ok: boolean, error?: string): void {
    this.store.recordTest(id, ok, error)
  }

  async setNotifyWhenOffline(id: string, enabled: boolean): Promise<void> {
    if (!this.store.setNotifyWhenOffline(id, enabled)) return
    this.bump()
    await this.notify()
  }

  async redactionValues(): Promise<string[]> {
    return this.store.redactionValues()
  }

  subscribe(listener: HarnessChangeListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Announce a derived change, such as a lifecycle deadline expiring. */
  refresh(): void {
    this.bump()
    void this.notify()
  }

  overlayThread(
    harnessId: string,
    thread: ClaraThread,
    scope?: { spaceID?: string; projectID?: string },
    hint?: ThreadHomeHint
  ): OverlaidThread {
    return this.metadata.overlayThread(harnessId, thread, scope, hint)
  }

  /**
   * Map an overlaid thread to its public shape. Internal services keep the
   * harness thread ID; API responses, events, URLs, and retained history use
   * the stable public ID.
   */
  publicThread(harnessId: string, thread: ClaraThread): ClaraThread {
    const harnessThreadID = thread.harnessThreadID ?? thread.id
    const publicID =
      (thread as Partial<OverlaidThread>).publicID ??
      this.metadata.publicIdForThread(harnessId, harnessThreadID) ??
      this.metadata.ensureThread(harnessId, harnessThreadID)
    const parentID = thread.parentID
      ? this.metadata.threadForPublicId(thread.parentID)
        ? thread.parentID
        : (this.metadata.publicIdForThread(harnessId, thread.parentID) ??
          this.metadata.ensureThread(harnessId, thread.parentID))
      : undefined
    return {
      ...thread,
      id: publicID,
      harnessThreadID,
      ...(parentID ? { parentID } : {}),
    }
  }

  private bump(): void {
    this.generationValue += 1
  }

  private async notify(): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener()
      } catch {
        // A listener must never make a saved connection unusable.
      }
    }
  }
}

/**
 * Bound a probe even if the transport ignores its abort signal. A hung probe
 * otherwise stays cached in the panel runtime and blocks every later snapshot.
 */
async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout: () => void
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          onTimeout()
          reject(timeoutError(timeoutMs))
        }, timeoutMs)
        timer.unref?.()
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function timeoutError(timeoutMs: number): Error {
  const error = new Error(`The adapter did not answer within ${timeoutMs}ms`)
  error.name = 'TimeoutError'
  return error
}

async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel()
  } catch {
    // The body may already be closed.
  }
}

function adapterInfo(info: HarnessInfo): {
  adapterVersion: string
  adapterInstalledAt?: number
  adapterRegistryId?: string
  adapterProvider?: string
  adapterSourceUrl?: string
  protocolVersion: number
  harnessVersion?: string
  capabilities: Record<string, unknown>
} {
  const adapter = info.adapter as HarnessInfo['adapter'] & {
    registryId?: unknown
    provider?: unknown
    sourceUrl?: unknown
  }
  const installedAt =
    typeof info.adapter.installedAt === 'string' ? Date.parse(info.adapter.installedAt) : NaN
  return {
    adapterVersion: info.adapter.version,
    ...(Number.isFinite(installedAt) ? { adapterInstalledAt: installedAt } : {}),
    ...(typeof adapter.registryId === 'string' && adapter.registryId.trim()
      ? { adapterRegistryId: adapter.registryId.trim() }
      : {}),
    ...(typeof adapter.provider === 'string' && adapter.provider.trim()
      ? { adapterProvider: adapter.provider.trim() }
      : {}),
    ...(typeof adapter.sourceUrl === 'string' && adapter.sourceUrl.trim()
      ? { adapterSourceUrl: adapter.sourceUrl.trim() }
      : {}),
    protocolVersion: info.protocol,
    ...(info.harness.version ? { harnessVersion: info.harness.version } : {}),
    capabilities: info.capabilities,
  }
}

function isHostResourceMetrics(value: unknown): value is HostResourceMetrics {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.sampledAt === 'string' &&
    typeof record.platform === 'string' &&
    typeof record.arch === 'string' &&
    typeof record.cpu === 'object' &&
    record.cpu !== null &&
    typeof record.memory === 'object' &&
    record.memory !== null &&
    Array.isArray(record.disks)
  )
}
