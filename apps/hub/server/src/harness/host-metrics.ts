import type { HostResourceMetrics } from '@clara/shared-types'
import type { HarnessHostResources } from './manager.ts'
import type { HarnessConnection } from './types.ts'

const HOST_METRICS_TTL_MS = 5_000
const HOST_METRICS_RETENTION_MS = 30_000

type HostMetricsCacheEntry = {
  generation: number
  at: number
  metrics?: HostResourceMetrics
  unsupported?: boolean
}

export type HostMetricsSource = {
  readonly generation: number
  list(): readonly HarnessConnection[]
  hostResources?(harnessId: string, timeoutMs?: number): Promise<HarnessHostResources>
}

/**
 * Shared cache for adapter host resource samples. The panel and Running use the
 * same instance so one adapter is not polled twice for the same sample. Successful
 * samples live for five seconds, a transient failure keeps the last sample for
 * up to thirty seconds, and an unsupported route is remembered until the adapter
 * reconnects (a new generation). Entries for offline adapters are dropped.
 */
export class HostMetricsCache {
  private readonly harness: HostMetricsSource
  private readonly cache = new Map<string, HostMetricsCacheEntry>()
  private readonly inFlight = new Map<string, Promise<HarnessHostResources>>()

  constructor(harness: HostMetricsSource) {
    this.harness = harness
  }

  async snapshot(
    now = Date.now(),
    harnessIDs?: ReadonlySet<string>
  ): Promise<Map<string, HostResourceMetrics>> {
    const generation = this.harness.generation
    const online = this.harness.list().filter((connection) => connection.online)
    const onlineIDs = new Set(online.map((connection) => connection.harnessId))
    for (const harnessId of this.cache.keys()) {
      if (!onlineIDs.has(harnessId)) this.cache.delete(harnessId)
    }

    const resources = new Map<string, HostResourceMetrics>()
    await Promise.all(
      online
        .filter((connection) => !harnessIDs || harnessIDs.has(connection.harnessId))
        .map(async (connection) => {
          const metrics = await this.metricsFor(connection.harnessId, generation, now)
          if (metrics) resources.set(connection.harnessId, metrics)
        })
    )
    return resources
  }

  private async metricsFor(
    harnessId: string,
    generation: number,
    now: number
  ): Promise<HostResourceMetrics | undefined> {
    const cached = this.cache.get(harnessId)
    if (cached && cached.generation === generation) {
      if (cached.unsupported) return undefined
      if (cached.metrics) {
        if (now - cached.at < HOST_METRICS_TTL_MS) return cached.metrics
      } else if (now - cached.at < HOST_METRICS_TTL_MS) {
        // A failed attempt backs off until the next poll.
        return undefined
      }
    }

    let pending = this.inFlight.get(harnessId)
    if (!pending) {
      pending = this.harness.hostResources?.(harnessId) ?? Promise.resolve({ state: 'unsupported' })
      this.inFlight.set(harnessId, pending)
      void pending.then(() => {
        if (this.inFlight.get(harnessId) === pending) this.inFlight.delete(harnessId)
      })
    }
    const outcome = await pending

    if (outcome.state === 'unsupported') {
      this.cache.set(harnessId, { generation, at: now, unsupported: true })
      return undefined
    }
    if (outcome.state === 'ok') {
      this.cache.set(harnessId, { generation, at: now, metrics: outcome.metrics })
      return outcome.metrics
    }

    if (
      cached?.metrics &&
      cached.generation === generation &&
      now - cached.at < HOST_METRICS_RETENTION_MS
    ) {
      return cached.metrics
    }
    this.cache.set(harnessId, { generation, at: now })
    return undefined
  }
}
