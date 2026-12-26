import { describe, expect, it } from 'vitest'
import type { ClaraModel, ClaraThread } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { costHarnessID, resolveThreadCost } from './use-thread-cost'

const THREAD = {
  id: 'thread-1',
  cost: 0,
  tokens: {
    input: 0,
    output: 0,
    reasoning: 0,
    cache: { read: 0, write: 0 },
  },
  model: { id: 'model', providerID: 'provider' },
} as ClaraThread

const SNAPSHOT: Pick<ChatSnapshot, 'cost' | 'tokens' | 'messages'> = {
  cost: 0,
  messages: [],
}

const MODEL: ClaraModel = {
  id: 'provider/model',
  modelID: 'model',
  providerID: 'provider',
  name: 'Model',
  capabilities: { tools: true, input: ['text'], output: ['text'] },
  variants: [],
  time: { released: 0 },
  cost: [{ input: 3, output: 15, cache: { read: 0.3, write: 3.75 } }],
  status: 'active',
  enabled: true,
  limit: { context: 200_000, output: 64_000 },
}

const USAGE = {
  input: 1_000,
  output: 0,
  reasoning: 0,
  cache: { read: 0, write: 0 },
}

describe('costHarnessID', () => {
  it('prices a thread with its own harness catalog', () => {
    expect(costHarnessID({ harnessID: 'harness-one' }, 'fallback')).toBe('harness-one')
  })

  it('falls back only when the thread has no recorded harness', () => {
    expect(costHarnessID({}, 'fallback')).toBe('fallback')
    expect(costHarnessID(undefined)).toBeUndefined()
  })
})

describe('resolveThreadCost', () => {
  it('keeps a positive reported cost over a harness estimate', () => {
    expect(
      resolveThreadCost({
        thread: { ...THREAD, cost: 1, estimatedCost: 2 },
        snapshot: SNAPSHOT,
        models: [MODEL],
        estimateMissing: true,
      })
    ).toEqual({ status: 'actual', value: 1 })
  })

  it('uses the harness estimate for a zero reported cost', () => {
    expect(
      resolveThreadCost({
        thread: { ...THREAD, estimatedCost: 2 },
        snapshot: SNAPSHOT,
        models: [MODEL],
        estimateMissing: true,
      })
    ).toEqual({ status: 'estimated', value: 2 })
  })

  it('estimates a zero reported cost from the model catalog', () => {
    expect(
      resolveThreadCost({
        thread: { ...THREAD, tokens: USAGE },
        snapshot: { ...SNAPSHOT, tokens: USAGE },
        models: [MODEL],
        estimateMissing: true,
      })
    ).toEqual({ status: 'estimated', value: 0.003 })
  })

  it('reports unavailable when a priced thread has no price list', () => {
    expect(
      resolveThreadCost({
        thread: { ...THREAD, tokens: USAGE },
        snapshot: { ...SNAPSHOT, tokens: USAGE },
        models: [{ ...MODEL, cost: [] }],
        estimateMissing: true,
      })
    ).toEqual({ status: 'unavailable' })
  })

  it('reports unavailable when the harness reports no cost and no estimate exists', () => {
    expect(
      resolveThreadCost({
        thread: { ...THREAD, costReported: false },
        snapshot: SNAPSHOT,
        models: [],
        estimateMissing: true,
      })
    ).toEqual({ status: 'unavailable' })
  })

  it('keeps a fresh thread at zero instead of marking it unavailable', () => {
    expect(
      resolveThreadCost({
        thread: THREAD,
        snapshot: SNAPSHOT,
        models: [MODEL],
        estimateMissing: true,
      })
    ).toEqual({ status: 'actual', value: 0 })
  })
})
