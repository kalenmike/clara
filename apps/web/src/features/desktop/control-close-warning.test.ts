import { describe, expect, it, vi } from 'vitest'
import type { CloseBehavior } from './close-warning-settings'
import {
  createCloseWarningController,
  endActiveThreads,
  type CloseWarningClient,
  type CloseWarningState,
} from './control-close-warning'

function fakeClient(
  activeResponses: Array<Record<string, unknown> | Error>,
  interruptImpl?: (input: { threadID: string }) => Promise<unknown>
) {
  let activeIndex = 0
  const active = vi.fn(async () => {
    const next = activeResponses[Math.min(activeIndex, activeResponses.length - 1)]
    activeIndex += 1
    if (next instanceof Error) throw next
    return next ?? {}
  })
  const interrupt = vi.fn(
    interruptImpl ??
      (async ({ threadID }: { threadID: string }) => ({ threadID, interrupted: true }))
  )
  const client = { thread: { active, interrupt } } as unknown as CloseWarningClient
  return { client, active, interrupt }
}

function setup(options: { preference?: CloseBehavior; client?: CloseWarningClient | null } = {}) {
  const preference = { behavior: options.preference ?? 'ask' }
  const client = { current: options.client ?? null }
  const calls: string[] = []
  const states: CloseWarningState[] = []
  const controller = createCloseWarningController({
    readPreference: () => preference.behavior,
    savePreference: (behavior) => {
      preference.behavior = behavior
      calls.push(`save:${behavior}`)
    },
    getClient: () => client.current,
    onChange: (state) => states.push(state),
    acknowledge: (requestId) => calls.push(`acknowledge:${requestId}`),
    cancel: (requestId) => calls.push(`cancel:${requestId}`),
    finish: (requestId) => calls.push(`finish:${requestId}`),
  })
  return { controller, calls, states, preference, client }
}

describe('close warning automatic close paths', () => {
  it('finishes immediately when the preference leaves threads running', async () => {
    const { client, active } = fakeClient([{ a: { type: 'running' } }])
    const { controller, calls, states } = setup({ preference: 'leave', client })

    await controller.handleCloseRequest(1)

    expect(active).not.toHaveBeenCalled()
    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(states).toEqual([])
  })

  it('finishes immediately when no hub client is available', async () => {
    const { controller, calls, states } = setup({ preference: 'ask', client: null })

    await controller.handleCloseRequest(2)

    expect(calls).toEqual(['acknowledge:2', 'finish:2'])
    expect(states).toEqual([])
  })

  it('finishes immediately when fetching active threads fails', async () => {
    const { client } = fakeClient([new Error('hub offline')])
    const { controller, calls, states } = setup({ client })

    await controller.handleCloseRequest(3)

    expect(calls).toEqual(['acknowledge:3', 'finish:3'])
    expect(states).toEqual([])
  })

  it('finishes immediately when no threads are active', async () => {
    const { client } = fakeClient([{}])
    const { controller, calls, states } = setup({ client })

    await controller.handleCloseRequest(4)

    expect(calls).toEqual(['acknowledge:4', 'finish:4'])
    expect(states).toEqual([])
  })

  it('shows the dialog when active threads exist', async () => {
    const { client } = fakeClient([{ a: { type: 'running' }, b: { type: 'running' } }])
    const { controller, calls, states } = setup({ client })

    await controller.handleCloseRequest(5)

    expect(calls).toEqual(['acknowledge:5'])
    expect(states).toEqual([
      {
        requestId: 5,
        activeCount: 2,
        dontAskAgain: false,
        automatic: false,
        ending: false,
        remaining: null,
      },
    ])
    expect(controller.getState()?.activeCount).toBe(2)
  })
})

describe('close warning prompt actions', () => {
  async function openPrompt(
    options: { preference?: CloseBehavior; active?: Record<string, unknown> } = {}
  ) {
    const { client, active, interrupt } = fakeClient([options.active ?? { a: { type: 'running' } }])
    const context = setup({ preference: options.preference ?? 'ask', client })
    await context.controller.handleCloseRequest(1)
    return { ...context, active, interrupt, client }
  }

  it('cancels without closing or changing the preference', async () => {
    const context = await openPrompt()
    context.controller.setDontAskAgain(true)

    context.controller.cancel()

    expect(context.calls).toEqual(['acknowledge:1', 'cancel:1'])
    expect(context.preference.behavior).toBe('ask')
    expect(context.controller.getState()).toBeNull()
  })

  it('closes keeping running and persists only a checked preference', async () => {
    const unchecked = await openPrompt()
    unchecked.controller.closeKeepingRunning()
    expect(unchecked.calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(unchecked.preference.behavior).toBe('ask')

    const checked = await openPrompt()
    checked.controller.setDontAskAgain(true)
    checked.controller.closeKeepingRunning()
    expect(checked.calls).toEqual(['acknowledge:1', 'save:leave', 'finish:1'])
    expect(checked.preference.behavior).toBe('leave')
  })

  it('ignores a duplicate close request while a dialog or fetch is active', async () => {
    let resolveActive: ((active: Record<string, unknown>) => void) | undefined
    const active = vi.fn(
      () =>
        new Promise<Record<string, unknown>>((resolve) => {
          resolveActive = resolve
        })
    )
    const interrupt = vi.fn()
    const client = { thread: { active, interrupt } } as unknown as CloseWarningClient
    const { controller, calls, states } = setup({ client })

    const first = controller.handleCloseRequest(1)
    await controller.handleCloseRequest(2)
    expect(calls).toEqual(['acknowledge:1'])

    resolveActive?.({ a: { type: 'running' } })
    await first

    expect(active).toHaveBeenCalledOnce()
    expect(states).toHaveLength(1)
    expect(states[0]?.requestId).toBe(1)

    await controller.handleCloseRequest(3)
    expect(active).toHaveBeenCalledOnce()
    expect(states).toHaveLength(1)
  })

  it('does not emit state after unmount', async () => {
    let resolveActive: ((active: Record<string, unknown>) => void) | undefined
    const active = vi.fn(
      () =>
        new Promise<Record<string, unknown>>((resolve) => {
          resolveActive = resolve
        })
    )
    const client = { thread: { active, interrupt: vi.fn() } } as unknown as CloseWarningClient
    const { controller, calls, states } = setup({ client })

    const pending = controller.handleCloseRequest(1)
    controller.dispose()
    resolveActive?.({ a: { type: 'running' } })
    await pending

    expect(states).toEqual([])
    expect(calls).toEqual(['acknowledge:1'])
  })
})

describe('close warning end flow', () => {
  it('interrupts every active thread in parallel and closes on success', async () => {
    const pending: Array<() => void> = []
    const { client, active, interrupt } = fakeClient(
      [{ a: { type: 'running' }, b: { type: 'running' } }, { a: {}, b: {} }, {}],
      ({ threadID }) =>
        new Promise((resolve) => {
          pending.push(() => resolve({ threadID, interrupted: true }))
        })
    )
    const { controller, calls, preference } = setup({ client })
    await controller.handleCloseRequest(1)
    controller.setDontAskAgain(true)

    const ending = controller.endThreads()
    await vi.waitFor(() => expect(interrupt).toHaveBeenCalledTimes(2))
    expect(interrupt).toHaveBeenCalledWith({ threadID: 'a', reason: 'client-closed' })
    expect(interrupt).toHaveBeenCalledWith({ threadID: 'b', reason: 'client-closed' })
    expect(controller.getState()?.ending).toBe(true)
    expect(calls).toEqual(['acknowledge:1'])

    for (const resolve of pending) resolve()
    await ending

    expect(active).toHaveBeenCalledTimes(3)
    expect(calls).toEqual(['acknowledge:1', 'save:end', 'finish:1'])
    expect(preference.behavior).toBe('end')
    expect(controller.getState()).toBeNull()
  })

  it('skips threads that finished before the end attempt', async () => {
    const { client, interrupt } = fakeClient(
      [{ a: { type: 'running' }, b: { type: 'running' } }, { b: { type: 'running' } }, {}],
      async ({ threadID }) => ({ threadID, interrupted: true })
    )
    const { controller, calls } = setup({ client })
    await controller.handleCloseRequest(1)

    await controller.endThreads()

    expect(interrupt).toHaveBeenCalledOnce()
    expect(interrupt).toHaveBeenCalledWith({ threadID: 'b', reason: 'client-closed' })
    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
  })

  it('reports remaining threads on partial failure without finishing or persisting preference', async () => {
    const { client } = fakeClient(
      [{ a: { type: 'running' }, b: { type: 'running' } }, { a: {}, b: {} }, { b: {} }],
      async ({ threadID }) => {
        if (threadID === 'b') throw new Error('could not interrupt')
        return { threadID, interrupted: true }
      }
    )
    const { controller, calls, preference } = setup({ client })
    await controller.handleCloseRequest(1)
    controller.setDontAskAgain(true)

    await controller.endThreads()

    expect(controller.getState()).toEqual({
      requestId: 1,
      activeCount: 1,
      dontAskAgain: true,
      automatic: false,
      ending: false,
      remaining: 1,
    })
    expect(calls).toEqual(['acknowledge:1'])
    expect(preference.behavior).toBe('ask')
  })

  it('treats a fulfilled interrupt that is still active as remaining', async () => {
    const { client } = fakeClient(
      [{ a: { type: 'running' } }, { a: { type: 'running' } }, { a: { type: 'running' } }],
      async ({ threadID }) => ({ threadID, interrupted: true })
    )
    const { controller, calls } = setup({ client })
    await controller.handleCloseRequest(1)

    await controller.endThreads()

    const state = controller.getState()
    expect(state?.remaining).toBe(1)
    expect(state?.activeCount).toBe(1)
    expect(calls).toEqual(['acknowledge:1'])
  })

  it('closes anyway with the checkbox applied after a failure', async () => {
    const { client } = fakeClient(
      [{ a: { type: 'running' } }, { a: { type: 'running' } }, { a: { type: 'running' } }],
      async () => {
        throw new Error('could not interrupt')
      }
    )
    const { controller, calls, preference } = setup({ client })
    await controller.handleCloseRequest(1)
    controller.setDontAskAgain(true)
    await controller.endThreads()
    expect(preference.behavior).toBe('ask')

    controller.closeAnyway()

    expect(calls).toEqual(['acknowledge:1', 'save:leave', 'finish:1'])
    expect(preference.behavior).toBe('leave')
    expect(controller.getState()).toBeNull()
  })

  it('retries the whole flow and includes newly started threads', async () => {
    const { client, active, interrupt } = fakeClient(
      [
        { a: { type: 'running' } },
        { a: { type: 'running' } },
        { b: { type: 'running' } },
        { b: { type: 'running' } },
        {},
      ],
      async ({ threadID }) => ({ threadID, interrupted: true })
    )
    const { controller, calls } = setup({ client })
    await controller.handleCloseRequest(1)
    await controller.endThreads()
    expect(controller.getState()?.remaining).toBe(1)

    await controller.endThreads()

    expect(active).toHaveBeenCalledTimes(5)
    expect(interrupt.mock.calls).toEqual([
      [{ threadID: 'a', reason: 'client-closed' }],
      [{ threadID: 'b', reason: 'client-closed' }],
    ])
    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(controller.getState()).toBeNull()
  })

  it('does not close if refetching active threads fails before interrupting', async () => {
    const { client, interrupt } = fakeClient(
      [{ a: { type: 'running' }, b: { type: 'running' } }, new Error('offline')],
      async () => ({ interrupted: true })
    )
    const { controller, calls } = setup({ client })
    await controller.handleCloseRequest(1)

    await controller.endThreads()

    expect(interrupt).not.toHaveBeenCalled()
    expect(controller.getState()?.remaining).toBe(2)
    expect(calls).toEqual(['acknowledge:1'])
  })
})

describe('close warning automatic end', () => {
  it('ends threads and closes without a choice', async () => {
    const { client, interrupt } = fakeClient([{ a: {} }, { a: {} }, {}])
    const { controller, calls, states } = setup({ preference: 'end', client })

    await controller.handleCloseRequest(1)

    expect(interrupt).toHaveBeenCalledWith({ threadID: 'a', reason: 'client-closed' })
    expect(states.some((state) => state?.automatic && state.ending)).toBe(true)
    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(controller.getState()).toBeNull()
  })

  it('closes when nothing is running or no client is available', async () => {
    for (const client of [fakeClient([{}]).client, null]) {
      const { controller, calls, states } = setup({ preference: 'end', client })
      await controller.handleCloseRequest(1)
      expect(calls).toEqual(['acknowledge:1', 'finish:1'])
      expect(states).toEqual([])
    }
  })

  it('stays open after a failure and leaves running for that close only', async () => {
    const { client } = fakeClient([{ a: {} }])
    const { controller, calls, preference } = setup({ preference: 'end', client })

    await controller.handleCloseRequest(1)

    expect(controller.getState()).toMatchObject({ automatic: true, ending: false, remaining: 1 })
    expect(calls).toEqual(['acknowledge:1'])

    controller.closeAnyway()
    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(preference.behavior).toBe('end')
  })
})

describe('endActiveThreads', () => {
  it('counts rejected requests and active threads after the refetch', async () => {
    const { client, interrupt } = fakeClient(
      [{ a: { type: 'running' }, b: { type: 'running' } }, { c: { type: 'running' } }],
      async ({ threadID }) => {
        if (threadID === 'a') throw new Error('rejected')
        return { threadID, interrupted: true }
      }
    )

    await expect(endActiveThreads(client, 2)).resolves.toEqual({ ok: false, remaining: 2 })
    expect(interrupt).toHaveBeenCalledTimes(2)
  })
})
