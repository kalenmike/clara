import type { ClaraClient } from '@clara/api-client'
import { HARNESS_KINDS } from '@clara/shared-types'

const POLL_MS = 1_000
const ONLINE_TIMEOUT_MS = 60_000
/** A harness that is just starting can fail its first health checks. */
const HEALTH_TIMEOUT_MS = 8_000
/** Installing takes minutes, so a dropped request must not end it. */
const MAX_POLL_FAILURES = 5

export type SetupHarness = {
  kind: string
  label: string
  /** Where to get the harness; Clara installs only its adapter. */
  installUrl: string
  installed: boolean
  version?: string
  state: 'idle' | 'connecting' | 'connected' | 'failed'
  /** Connected, but the harness needs something first, such as signing in. */
  notice?: string
  error?: string
  /** The install log, kept only for a failure. */
  log?: string[]
}

export type HarnessSetupSnapshot = {
  /** Reading the hub, before the list means anything. */
  loading: boolean
  error: string | null
  harnesses: SetupHarness[]
}

/** The hub calls this needs, from a connected client. */
export type HarnessSetupClient = {
  harness: Pick<ClaraClient['harness'], 'list' | 'pairing'>
  install: Pick<ClaraClient['install'], 'harnesses' | 'startJob' | 'job'>
}

export type HarnessSetupOptions = {
  /** Read on every call, so a reconnect does not strand an install. */
  client: () => HarnessSetupClient
  /** Test seam. */
  wait?: (ms: number) => Promise<void>
}

/**
 * Connect a harness on the hub's own machine: find what is installed, install
 * the adapter there, and wait until it is online.
 */
export class HarnessSetup {
  private readonly client: () => HarnessSetupClient
  private readonly wait: (ms: number) => Promise<void>
  private readonly listeners = new Set<() => void>()
  private closed = false
  private snapshot: HarnessSetupSnapshot = {
    loading: true,
    error: null,
    harnesses: HARNESS_KINDS.map(({ kind, label, installUrl }) => ({
      kind,
      label,
      installUrl,
      installed: false,
      state: 'idle',
    })),
  }

  constructor(options: HarnessSetupOptions) {
    this.client = options.client
    this.wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  }

  getSnapshot = (): HarnessSetupSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Find installed harnesses and the ones already connected. */
  detect = async (): Promise<void> => {
    this.closed = false
    this.update({ loading: true, error: null })
    try {
      const client = this.client()
      const [detected, connections] = await Promise.all([
        // An older hub cannot detect harnesses; the user can still pick one later.
        client.install.harnesses().catch((cause: unknown) => {
          if ((cause as { status?: unknown } | null)?.status === 404) return { harnesses: [] }
          throw cause
        }),
        client.harness.list(),
      ])
      this.update({
        loading: false,
        harnesses: this.snapshot.harnesses.map((harness) => {
          const found = detected.harnesses.find((item) => item.kind === harness.kind)
          const online = connections.filter((item) => item.kind === harness.kind && item.online)
          return {
            ...harness,
            installed: found?.installed === true,
            ...(found?.version ? { version: found.version } : {}),
            ...(online.length > 0
              ? { state: 'connected' as const, notice: healthNotice(online) }
              : {}),
          }
        }),
      })
    } catch (cause) {
      this.update({ loading: false, error: errorText(cause) })
    }
  }

  /** Install the adapter for one harness and wait for it to come online. */
  connect = async (kind: string): Promise<void> => {
    const harness = this.snapshot.harnesses.find((item) => item.kind === kind)
    if (!harness || harness.state === 'connecting' || harness.state === 'connected') return
    this.change(kind, { state: 'connecting', error: undefined, log: undefined })
    let log: string[] = []
    let pairingId: string | undefined
    try {
      const { pairing, registryId } = await this.client().harness.pairing.create({
        kind,
        method: 'local',
        transport: 'local',
      })
      pairingId = pairing.id
      let job = await this.client().install.startJob({
        kind,
        method: 'local',
        pairingCode: pairing.code,
        ...(registryId ? { registryId } : {}),
      })
      const { id } = job
      while (job.state === 'running') {
        await this.wait(POLL_MS)
        if (this.closed) return
        job = await this.retrying(() => this.client().install.job({ id }))
      }
      log = job.lines
      if (job.state !== 'succeeded') throw new Error(job.error ?? 'The install did not finish.')
      await this.waitUntilOnline(kind)
      const notice = await this.waitUntilHealthy(kind)
      if (!this.closed) this.change(kind, { state: 'connected', notice })
    } catch (cause) {
      if (this.closed) return
      this.change(kind, {
        state: 'failed',
        error: errorText(cause),
        ...(log.length > 0 ? { log } : {}),
      })
      if (pairingId) {
        // The code may already be used or cancelled; it expires either way.
        await this.client()
          .harness.pairing.cancel({ id: pairingId })
          .catch(() => undefined)
      }
    }
  }

  /** Stop reporting. An install already running on the hub continues. */
  close = (): void => {
    this.closed = true
  }

  private async waitUntilOnline(kind: string): Promise<void> {
    for (let waited = 0; ; waited += POLL_MS) {
      const connections = await this.retrying(() => this.client().harness.list())
      if (this.closed || connections.some((item) => item.kind === kind && item.online)) return
      if (waited >= ONLINE_TIMEOUT_MS) {
        throw new Error('The adapter was installed but did not connect to the hub.')
      }
      await this.wait(POLL_MS)
    }
  }

  /** The hub's reason the harness cannot work yet, or undefined when it can. */
  private async waitUntilHealthy(kind: string): Promise<string | undefined> {
    for (let waited = 0; ; waited += POLL_MS) {
      const connections = await this.retrying(() => this.client().harness.list())
      const online = connections.filter((item) => item.kind === kind && item.online)
      const healthy = online.some((item) => item.harnessReachable === true)
      if (healthy || this.closed) return undefined
      if (waited >= HEALTH_TIMEOUT_MS) return healthNotice(online)
      await this.wait(POLL_MS)
    }
  }

  private async retrying<T>(read: () => Promise<T>): Promise<T> {
    for (let failures = 1; ; failures++) {
      try {
        // Built inside the try: a dropped connection throws before any request.
        return await read()
      } catch (cause) {
        if (this.closed || failures >= MAX_POLL_FAILURES) throw cause
        await this.wait(POLL_MS * failures)
      }
    }
  }

  private change(kind: string, patch: Partial<SetupHarness>): void {
    this.update({
      harnesses: this.snapshot.harnesses.map((item) =>
        item.kind === kind ? { ...item, ...patch } : item
      ),
    })
  }

  private update(patch: Partial<HarnessSetupSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch }
    for (const listener of this.listeners) listener()
  }
}

function healthNotice(
  online: { harnessReachable?: boolean; harnessError?: string }[]
): string | undefined {
  if (online.some((item) => item.harnessReachable !== false)) return undefined
  return online.find((item) => item.harnessError)?.harnessError
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
