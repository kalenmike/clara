import { describe, expect, it } from 'vitest'
import type { HostResourceMetrics } from '@clara/shared-types'
import { HostMetricsCache, type HostMetricsSource } from '../src/harness/host-metrics.ts'
import type { HarnessHostResources } from '../src/harness/manager.ts'

function metrics(platform = 'linux'): HostResourceMetrics {
  return {
    sampledAt: new Date(1_000).toISOString(),
    platform,
    arch: 'x64',
    cpu: { cores: 2, hostCores: 4, usagePercent: 25, source: 'cgroup' },
    memory: {
      totalBytes: 4 * 1024 ** 3,
      freeBytes: 1024 ** 3,
      usedPercent: 75,
      source: 'cgroup',
    },
    disks: [
      {
        label: 'Adapter data',
        path: '/data',
        totalBytes: 100,
        freeBytes: 25,
        usedPercent: 75,
      },
    ],
  }
}

type Outcome = HarnessHostResources | (() => Promise<HarnessHostResources>)

function createSource(online: Record<string, boolean>) {
  const states = new Map(Object.entries(online))
  const outcomes = new Map<string, Outcome>()
  let generation = 1
  let calls = 0
  const source: HostMetricsSource = {
    get generation() {
      return generation
    },
    list: () =>
      [...states].map(([harnessId, isOnline]) => ({
        id: `connection-${harnessId}`,
        harnessId,
        kind: 'opencode',
        label: harnessId,
        transport: 'local' as const,
        online: isOnline,
        capabilities: {},
        credentialConfigured: true,
        createdAt: 1,
        updatedAt: 1,
      })),
    hostResources: async (harnessId) => {
      calls += 1
      const outcome = outcomes.get(harnessId) ?? { state: 'unavailable' }
      return typeof outcome === 'function' ? outcome() : outcome
    },
  }
  return {
    source,
    outcomes,
    calls: () => calls,
    setOnline: (harnessId: string, isOnline: boolean) => states.set(harnessId, isOnline),
    bumpGeneration: () => {
      generation += 1
    },
  }
}

describe('HostMetricsCache', () => {
  it('caches successful samples for five seconds', async () => {
    const fake = createSource({ a: true })
    fake.outcomes.set('a', { state: 'ok', metrics: metrics('first') })
    const cache = new HostMetricsCache(fake.source)

    const first = await cache.snapshot(1_000)
    expect(first.get('a')?.platform).toBe('first')
    expect(fake.calls()).toBe(1)

    fake.outcomes.set('a', { state: 'ok', metrics: metrics('second') })
    const cached = await cache.snapshot(5_999)
    expect(cached.get('a')?.platform).toBe('first')
    expect(fake.calls()).toBe(1)

    const refreshed = await cache.snapshot(6_001)
    expect(refreshed.get('a')?.platform).toBe('second')
    expect(fake.calls()).toBe(2)
  })

  it('retains the last sample through a transient failure within thirty seconds', async () => {
    const fake = createSource({ a: true })
    fake.outcomes.set('a', { state: 'ok', metrics: metrics('first') })
    const cache = new HostMetricsCache(fake.source)

    await cache.snapshot(0)
    fake.outcomes.set('a', { state: 'unavailable' })

    const retained = await cache.snapshot(29_999)
    expect(retained.get('a')?.platform).toBe('first')
    expect(fake.calls()).toBe(2)

    const expired = await cache.snapshot(60_000)
    expect(expired.get('a')).toBeUndefined()
    expect(fake.calls()).toBe(3)
  })

  it('remembers an unsupported route until the harness generation changes', async () => {
    const fake = createSource({ a: true })
    fake.outcomes.set('a', { state: 'unsupported' })
    const cache = new HostMetricsCache(fake.source)

    expect((await cache.snapshot(0)).get('a')).toBeUndefined()
    expect(fake.calls()).toBe(1)

    expect((await cache.snapshot(60_000)).get('a')).toBeUndefined()
    expect(fake.calls()).toBe(1)

    fake.bumpGeneration()
    fake.outcomes.set('a', { state: 'ok', metrics: metrics('after-reconnect') })
    expect((await cache.snapshot(60_001)).get('a')?.platform).toBe('after-reconnect')
    expect(fake.calls()).toBe(2)
  })

  it('drops cached samples when an adapter goes offline', async () => {
    const fake = createSource({ a: true })
    fake.outcomes.set('a', { state: 'ok', metrics: metrics() })
    const cache = new HostMetricsCache(fake.source)

    await cache.snapshot(0)
    expect(fake.calls()).toBe(1)

    fake.setOnline('a', false)
    expect((await cache.snapshot(1_000)).size).toBe(0)
    expect(fake.calls()).toBe(1)

    fake.setOnline('a', true)
    expect((await cache.snapshot(1_001)).get('a')).toEqual(metrics())
    expect(fake.calls()).toBe(2)
  })

  it('dedupes concurrent requests for the same adapter', async () => {
    const fake = createSource({ a: true })
    let resolve!: (outcome: HarnessHostResources) => void
    fake.outcomes.set('a', () => new Promise((done) => (resolve = done)))
    const cache = new HostMetricsCache(fake.source)

    const first = cache.snapshot(0)
    const second = cache.snapshot(0)
    expect(fake.calls()).toBe(1)

    resolve({ state: 'ok', metrics: metrics() })
    const [left, right] = await Promise.all([first, second])
    expect(left.get('a')).toEqual(metrics())
    expect(right.get('a')).toEqual(metrics())
    expect(fake.calls()).toBe(1)
  })

  it('only polls the requested online harnesses while still cleaning offline entries', async () => {
    const fake = createSource({ a: true, b: true, c: false })
    fake.outcomes.set('a', { state: 'ok', metrics: metrics('a') })
    fake.outcomes.set('b', { state: 'ok', metrics: metrics('b') })
    const cache = new HostMetricsCache(fake.source)

    const scoped = await cache.snapshot(0, new Set(['b']))
    expect([...scoped.keys()]).toEqual(['b'])
    expect(fake.calls()).toBe(1)

    const all = await cache.snapshot(1_000)
    expect([...all.keys()].sort()).toEqual(['a', 'b'])
    expect(fake.calls()).toBe(2)
  })
})
