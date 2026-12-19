import { expect, it, vi } from 'vitest'
import { createDeliveryCycle } from '../src/delivery-cycle.ts'
import type { DeliveryAlert, DeliveryRun, DeliveryState } from '../src/delivery.ts'

const run = (overrides: Partial<DeliveryRun> = {}): DeliveryRun => ({
  id: 21,
  state: 'completed',
  pipeline_ref: 'std:software/bug',
  parent_run_id: null,
  origin_thread_id: 'ses_origin',
  origin_harness: 'opencode',
  origin_agent: 'clara',
  ...overrides,
})

const alert = (overrides: Partial<DeliveryAlert> = {}): DeliveryAlert => ({
  id: 7,
  run_id: 21,
  step_path: '1-identify_bug',
  kind: 'failure',
  title: 'Step failed: identify_bug',
  body: 'The step failed.',
  ...overrides,
})

const emptyState = (): DeliveryState => ({ alerts: new Set(), runs: new Set() })

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {}
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

it('delivers one terminal message when two cycles overlap', async () => {
  const state = emptyState()
  const started = deferred()
  const release = deferred()
  let delivered = 0
  const cycle = createDeliveryCycle({
    load: async () => ({ runs: [run()], alerts: [] }),
    usableOrigin: async () => true,
    deliver: async () => {
      delivered += 1
      started.resolve()
      await release.promise
    },
    state,
    persist: () => {},
    interfaceAgent: 'clara',
  })

  const first = cycle()
  await started.promise
  await cycle()
  expect(delivered).toBe(1)

  release.resolve()
  await first
  expect([...state.runs]).toEqual([21])
})

it('does not deliver the same completed run on a later cycle', async () => {
  const state = emptyState()
  const delivered: string[] = []
  const cycle = createDeliveryCycle({
    load: async () => ({ runs: [run()], alerts: [] }),
    usableOrigin: async () => true,
    deliver: async (message) => {
      delivered.push(message.text)
    },
    state,
    persist: () => {},
  })

  await cycle()
  await cycle()
  expect(delivered.length).toBe(1)
})

it('reserves the run before the prompt resolves', async () => {
  const state = emptyState()
  let reservedDuringPrompt = false
  const cycle = createDeliveryCycle({
    load: async () => ({ runs: [run()], alerts: [] }),
    usableOrigin: async () => true,
    deliver: async () => {
      reservedDuringPrompt = state.runs.has(21)
    },
    state,
    persist: () => {},
  })

  await cycle()
  expect(reservedDuringPrompt).toBe(true)
})

it('persists the reservation before the prompt', async () => {
  const order: string[] = []
  const cycle = createDeliveryCycle({
    load: async () => ({ runs: [run()], alerts: [] }),
    usableOrigin: async () => true,
    deliver: async () => {
      order.push('deliver')
    },
    state: emptyState(),
    persist: () => {
      order.push('persist')
    },
  })

  await cycle()
  expect(order).toEqual(['persist', 'deliver'])
})

it('rolls back a failed delivery so the next cycle retries it', async () => {
  const state = emptyState()
  let attempts = 0
  const cycle = createDeliveryCycle({
    load: async () => ({ runs: [run()], alerts: [alert()] }),
    usableOrigin: async () => true,
    deliver: async () => {
      attempts += 1
      if (attempts === 1) throw new Error('provider unavailable')
    },
    state,
    persist: () => {},
    onError: () => {},
  })

  await cycle()
  expect(attempts).toBe(1)
  expect([...state.runs]).toEqual([])
  expect([...state.alerts]).toEqual([])

  await cycle()
  expect(attempts).toBe(2)
  expect([...state.runs]).toEqual([21])
  expect([...state.alerts]).toEqual([7])
})

it('a failed poll does not wedge later cycles', async () => {
  let polls = 0
  const delivered: number[] = []
  const cycle = createDeliveryCycle({
    load: async () => {
      polls += 1
      if (polls === 1) throw new Error('service restarting')
      return { runs: [run()], alerts: [] }
    },
    usableOrigin: async () => true,
    deliver: async (message) => {
      delivered.push(message.runID)
    },
    state: emptyState(),
    persist: () => {},
  })

  await cycle()
  await cycle()
  expect(delivered).toEqual([21])
})

it('delivers a terminal run once across independent adapter instances', async () => {
  let claimed = false
  let delivered = 0
  const cycle = (state: DeliveryState) =>
    createDeliveryCycle({
      load: async () => ({ runs: [run()], alerts: [] }),
      usableOrigin: async () => true,
      claim: async (message) => {
        if (claimed) return null
        claimed = true
        return message
      },
      deliver: async () => {
        delivered += 1
      },
      state,
      persist: () => {},
    })

  const one = emptyState()
  const two = emptyState()
  await Promise.all([cycle(one)(), cycle(two)()])

  expect(delivered).toBe(1)
  expect([...one.runs]).toEqual([21])
  expect([...two.runs]).toEqual([21])
})

it('stops re-claiming a message another instance owns', async () => {
  let claims = 0
  let delivered = 0
  const state = emptyState()
  const cycle = createDeliveryCycle({
    load: async () => ({ runs: [run()], alerts: [] }),
    usableOrigin: async () => true,
    claim: async () => {
      claims += 1
      return null
    },
    deliver: async () => {
      delivered += 1
    },
    state,
    persist: () => {},
  })

  await cycle()
  expect(claims).toBe(1)
  expect(delivered).toBe(0)
  expect([...state.runs]).toEqual([21])

  await cycle()
  expect(claims).toBe(1)
  expect(delivered).toBe(0)
})

it('releases the claim when the prompt rejects so another cycle retries', async () => {
  const state = emptyState()
  let attempts = 0
  let released = 0
  const cycle = createDeliveryCycle({
    load: async () => ({ runs: [run()], alerts: [] }),
    usableOrigin: async () => true,
    claim: async (message) => message,
    release: async () => {
      released += 1
    },
    deliver: async () => {
      attempts += 1
      if (attempts === 1) throw new Error('provider unavailable')
    },
    state,
    persist: () => {},
    onError: () => {},
  })

  await cycle()
  expect(attempts).toBe(1)
  expect(released).toBe(1)
  expect([...state.runs]).toEqual([])

  await cycle()
  expect(attempts).toBe(2)
  expect(released).toBe(1)
  expect([...state.runs]).toEqual([21])
})

it('logs a delivery failure through the adapter logger when no onError is given', async () => {
  const lines: string[] = []
  const write = vi
    .spyOn(process.stderr, 'write')
    .mockImplementation((chunk: string | Uint8Array) => {
      lines.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'))
      return true
    })
  try {
    const cycle = createDeliveryCycle({
      load: async () => ({ runs: [run()], alerts: [] }),
      usableOrigin: async () => true,
      deliver: async () => {
        throw new Error('provider unavailable')
      },
      state: emptyState(),
      persist: () => {},
    })
    await cycle()
  } finally {
    write.mockRestore()
  }
  expect(lines.join('')).toMatch(
    /ERROR \[adapter\] delivery to the origin thread failed: provider unavailable/
  )
})
