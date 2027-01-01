import { describe, expect, it, vi } from 'vitest'
import type { HarnessManager } from '../src/harness/manager.ts'
import {
  ADAPTER_START_TIMEOUT_MS,
  ADAPTER_STOP_TIMEOUT_MS,
  evaluateAdapterLifecycle,
  lifecycleTarget,
  settleAdapterLifecycle,
  type AdapterLifecycleRecord,
} from '../src/harness/lifecycle.ts'
import {
  AdapterLifecycleService,
  readLocalAdapterComposition,
  type AdapterLifecycleComposition,
} from '../src/harness/lifecycle-service.ts'
import type { AdapterLifecycleStore } from '../src/harness/lifecycle-store.ts'

const NOW = 1_000_000

function record(overrides: Partial<AdapterLifecycleRecord> = {}): AdapterLifecycleRecord {
  return {
    target: lifecycleTarget('opencode'),
    desired: 'running',
    phase: 'starting',
    attemptID: 'attempt-1',
    requestedAt: NOW,
    deadlineAt: NOW + ADAPTER_START_TIMEOUT_MS,
    dispatch: 'pending',
    updatedAt: NOW,
    ...overrides,
  }
}

describe('adapter lifecycle evaluation', () => {
  it('shows Starting until the deadline and then times out', () => {
    const value = record()
    expect(evaluateAdapterLifecycle(value, { online: false }, NOW + 1)).toMatchObject({
      state: 'starting',
      desired: 'running',
      deadlineAt: new Date(NOW + ADAPTER_START_TIMEOUT_MS).toISOString(),
    })
    expect(
      evaluateAdapterLifecycle(value, { online: false }, NOW + ADAPTER_START_TIMEOUT_MS)
    ).toMatchObject({
      state: 'error',
      reason: 'start_timeout',
    })
  })

  it('heals a late start and clears an old command failure when online', () => {
    const timedOut = record({ deadlineAt: NOW - 1 })
    expect(evaluateAdapterLifecycle(timedOut, { online: true }, NOW)).toMatchObject({
      state: 'online',
    })
    const failed = record({
      error: 'start_failed',
      errorMessage: 'spawn failed',
      dispatch: 'failed',
    })
    expect(evaluateAdapterLifecycle(failed, { online: true }, NOW)).toMatchObject({
      state: 'online',
    })
  })

  it('treats a failed command as Error before the start deadline', () => {
    const failed = record({
      error: 'start_failed',
      errorMessage: 'spawn failed',
      dispatch: 'failed',
    })
    expect(evaluateAdapterLifecycle(failed, { online: false }, NOW)).toMatchObject({
      state: 'error',
      reason: 'start_failed',
      message: 'spawn failed',
    })
  })

  it('reports an unhealthy connected harness without claiming Online', () => {
    const settled = record({ phase: 'idle', dispatch: 'sent' })
    expect(
      evaluateAdapterLifecycle(settled, { online: true, harnessReachable: false }, NOW)
    ).toMatchObject({
      state: 'error',
      reason: 'harness_unreachable',
    })
  })

  it('shows Offline only after a requested stop is confirmed', () => {
    const stopping = record({
      desired: 'stopped',
      phase: 'stopping',
      deadlineAt: NOW + ADAPTER_STOP_TIMEOUT_MS,
    })
    expect(evaluateAdapterLifecycle(stopping, { online: true }, NOW + 1)).toMatchObject({
      state: 'stopping',
      desired: 'stopped',
    })
    expect(evaluateAdapterLifecycle(stopping, { online: false }, NOW + 1)).toMatchObject({
      state: 'offline',
      desired: 'stopped',
    })
  })

  it('times out a stop that stays connected and lets a late stop settle', () => {
    const stopping = record({
      desired: 'stopped',
      phase: 'stopping',
      deadlineAt: NOW + ADAPTER_STOP_TIMEOUT_MS,
    })
    expect(
      evaluateAdapterLifecycle(stopping, { online: true }, NOW + ADAPTER_STOP_TIMEOUT_MS)
    ).toMatchObject({
      state: 'error',
      reason: 'stop_timeout',
    })
    expect(
      evaluateAdapterLifecycle(stopping, { online: false }, NOW + ADAPTER_STOP_TIMEOUT_MS + 1)
    ).toMatchObject({ state: 'offline' })
  })

  it('reports an adapter that returns after it was stopped', () => {
    const stopped = record({ desired: 'stopped', phase: 'idle', dispatch: 'none' })
    expect(evaluateAdapterLifecycle(stopped, { online: true }, NOW)).toMatchObject({
      state: 'error',
      reason: 'returned_after_stop',
    })
  })

  it('distinguishes a lost connection from an intentional stop', () => {
    const running = record({ phase: 'idle', dispatch: 'sent' })
    expect(evaluateAdapterLifecycle(running, { online: false }, NOW)).toMatchObject({
      state: 'error',
      reason: 'connection_lost',
    })
  })

  it('settles matched observations so a later violation is detectable', () => {
    const stopping = record({ desired: 'stopped', phase: 'stopping' })
    const settled = settleAdapterLifecycle(stopping, { online: false }, NOW + 5)
    expect(settled).toMatchObject({ phase: 'idle', dispatch: 'none' })
    expect(settled.deadlineAt).toBeUndefined()
    expect(evaluateAdapterLifecycle(settled, { online: true }, NOW + 10)).toMatchObject({
      state: 'error',
      reason: 'returned_after_stop',
    })
  })
})

function memoryStore(): AdapterLifecycleStore & { records: Map<string, AdapterLifecycleRecord> } {
  const records = new Map<string, AdapterLifecycleRecord>()
  return {
    records,
    get: (target) => records.get(target),
    list: () => [...records.values()],
    put: (value) => {
      records.set(value.target, value)
    },
  } as AdapterLifecycleStore & { records: Map<string, AdapterLifecycleRecord> }
}

function fakeHarness(online: { value: boolean }) {
  return {
    list: () => [
      {
        kind: 'opencode',
        transport: 'local' as const,
        online: online.value,
        host: { hostname: 'goose', installMethod: 'local' as const },
      },
    ],
    subscribe: () => () => undefined,
    refresh: vi.fn(),
  } as unknown as HarnessManager
}

function composition(adapters: Partial<AdapterLifecycleComposition['adapters']>) {
  return {
    adapters: {
      opencode: false,
      claude: false,
      pi: false,
      antigravity: false,
      codex: false,
      ...adapters,
    },
  } satisfies AdapterLifecycleComposition
}

describe('adapter lifecycle service', () => {
  it('adopts previously stopped adapters as quiet Offline on boot', () => {
    const store = memoryStore()
    const service = new AdapterLifecycleService({
      store,
      harness: fakeHarness({ value: false }),
      composition: composition({ opencode: false }),
      clock: () => NOW,
    })
    service.start()
    try {
      expect(service.statusForKind('opencode')).toMatchObject({
        state: 'offline',
        desired: 'stopped',
      })
      expect(store.get(lifecycleTarget('opencode'))).toMatchObject({
        desired: 'stopped',
        phase: 'idle',
        dispatch: 'none',
      })
    } finally {
      service.stop()
    }
  })

  it('starts the clock for adapters that should run on boot', () => {
    const store = memoryStore()
    let now = NOW
    const service = new AdapterLifecycleService({
      store,
      harness: fakeHarness({ value: false }),
      composition: composition({ opencode: true }),
      clock: () => now,
    })
    service.start()
    try {
      expect(service.statusForKind('opencode')).toMatchObject({ state: 'starting' })
      now += ADAPTER_START_TIMEOUT_MS
      expect(service.statusForKind('opencode')).toMatchObject({
        state: 'error',
        reason: 'start_timeout',
      })
    } finally {
      service.stop()
    }
  })

  it('keeps a lifecycle record that already exists', () => {
    const store = memoryStore()
    store.put(
      record({
        desired: 'running',
        phase: 'idle',
        dispatch: 'none',
        attemptID: 'existing',
      })
    )
    const service = new AdapterLifecycleService({
      store,
      harness: fakeHarness({ value: false }),
      composition: composition({ opencode: false }),
      clock: () => NOW,
    })
    service.start()
    try {
      expect(store.get(lifecycleTarget('opencode'))?.desired).toBe('running')
      expect(store.get(lifecycleTarget('opencode'))?.attemptID).toBe('existing')
    } finally {
      service.stop()
    }
  })

  it('keeps local lifecycle off containers and other machines of the same kind', () => {
    const store = memoryStore()
    const goose = {
      kind: 'opencode',
      transport: 'local' as const,
      online: false,
      host: { hostname: 'goose', installMethod: 'local' as const },
    }
    const container = {
      kind: 'opencode',
      transport: 'local' as const,
      online: false,
      host: { hostname: '50233e478784', installMethod: 'docker' as const },
    }
    const remote = {
      kind: 'opencode',
      transport: 'forward' as const,
      online: true,
      host: { hostname: 'falcon', installMethod: 'ssh' as const },
    }
    const harness = {
      list: () => [goose, container, remote],
      subscribe: () => () => undefined,
      refresh: vi.fn(),
    } as unknown as HarnessManager
    const service = new AdapterLifecycleService({
      store,
      harness,
      composition: composition({ opencode: false }),
      clock: () => NOW,
    })
    service.start()
    try {
      expect(service.view(goose)).toMatchObject({ state: 'offline' })
      expect(service.view(container)).toBeUndefined()
      expect(service.view(remote)).toBeUndefined()
    } finally {
      service.stop()
    }
  })

  it('does not count an online container as the local adapter connecting', () => {
    const store = memoryStore()
    const harness = {
      list: () => [
        {
          kind: 'opencode',
          transport: 'local' as const,
          online: false,
          host: { hostname: 'goose', installMethod: 'local' as const },
        },
        {
          kind: 'opencode',
          transport: 'local' as const,
          online: true,
          host: { hostname: '50233e478784', installMethod: 'docker' as const },
        },
      ],
      subscribe: () => () => undefined,
      refresh: vi.fn(),
    } as unknown as HarnessManager
    const service = new AdapterLifecycleService({
      store,
      harness,
      composition: composition({ opencode: true }),
      clock: () => NOW,
    })
    service.start()
    try {
      expect(service.statusForKind('opencode')).toMatchObject({ state: 'starting' })
    } finally {
      service.stop()
    }
  })

  it('does not treat a missing composition file as every adapter stopped', () => {
    expect(
      readLocalAdapterComposition('/nonexistent-clara-config', {
        CLARA_COMPOSITION_FILE: '/nonexistent-clara-config/composition.json',
      })
    ).toBeUndefined()
  })

  it('accepts a start immediately, persists intent and starts the command', async () => {
    const store = memoryStore()
    const online = { value: false }
    let finish: (() => void) | undefined
    const execute = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    const service = new AdapterLifecycleService({
      store,
      harness: fakeHarness(online),
      execute,
      clock: () => NOW,
    })

    expect(service.request('opencode', 'start')).toMatchObject({
      state: 'starting',
      desired: 'running',
    })
    expect(store.get(lifecycleTarget('opencode'))).toMatchObject({
      desired: 'running',
      phase: 'starting',
      dispatch: 'pending',
    })
    expect(execute).toHaveBeenCalledWith('opencode', 'start')
    finish?.()
    await Promise.resolve()
    expect(store.get(lifecycleTarget('opencode'))?.dispatch).toBe('sent')
  })

  it('records a rejected start command as an error unless the adapter connected', async () => {
    const store = memoryStore()
    const online = { value: false }
    const service = new AdapterLifecycleService({
      store,
      harness: fakeHarness(online),
      execute: () => Promise.reject(new Error('no cli')),
      clock: () => NOW,
    })
    service.request('opencode', 'start')
    await Promise.resolve()
    expect(service.statusForKind('opencode')).toMatchObject({
      state: 'error',
      reason: 'start_failed',
    })
  })

  it('does not revive an old failure after the user reverses intent', async () => {
    const store = memoryStore()
    const online = { value: false }
    let rejectStart: ((cause: Error) => void) | undefined
    const service = new AdapterLifecycleService({
      store,
      harness: fakeHarness(online),
      execute: () =>
        new Promise<void>((_resolve, reject) => {
          rejectStart = reject
        }),
      clock: () => NOW,
    })
    service.request('opencode', 'start')
    service.request('opencode', 'stop')
    online.value = false
    rejectStart?.(new Error('late start failure'))
    await Promise.resolve()
    expect(store.get(lifecycleTarget('opencode'))?.desired).toBe('stopped')
    expect(service.statusForKind('opencode')).toMatchObject({ state: 'offline' })
  })
})
