import { describe, expect, it, vi } from 'vitest'
import type {
  ClaraClosingBackground,
  ClaraClosingStopRequest,
  ClaraClosingThread,
  ClaraClosingWork,
} from '@clara/api-contract'
import type { CloseBehavior } from './close-warning-settings'
import {
  countCloseWarningWork,
  createCloseWarningController,
  stopClosingWork,
  type CloseWarningClient,
  type CloseWarningState,
} from './control-close-warning'

function thread(threadID: string, overrides: Partial<ClaraClosingThread> = {}): ClaraClosingThread {
  return {
    threadID,
    harnessID: 'harness-1',
    rootThreadID: overrides.rootThreadID ?? threadID,
    ...overrides,
  }
}

function background(
  threadID: string,
  workID: string,
  stoppable = true,
  kind: ClaraClosingBackground['kind'] = 'command'
): ClaraClosingBackground {
  return {
    threadID,
    harnessID: 'harness-1',
    workID,
    kind,
    name: workID,
    stoppable,
  }
}

function work(partial: Partial<ClaraClosingWork> = {}): ClaraClosingWork {
  return { threads: partial.threads ?? [], background: partial.background ?? [] }
}

type FakeStep<T> = T | Error

function stepAt<T>(queue: Array<FakeStep<T>>, index: number): FakeStep<T> {
  return queue[Math.min(index, queue.length - 1)]!
}

function fakeClient(
  options: {
    closing?: Array<FakeStep<ClaraClosingWork>>
    stopClosing?:
      | Array<FakeStep<ClaraClosingWork>>
      | ((input: ClaraClosingStopRequest) => Promise<ClaraClosingWork>)
  } = {}
) {
  let closingIndex = 0
  let stopIndex = 0
  const closing = vi.fn(async (): Promise<ClaraClosingWork> => {
    const next = stepAt(options.closing ?? [work()], closingIndex)
    closingIndex += 1
    if (next instanceof Error) throw next
    return next
  })
  const stopClosing = vi.fn(async (input: ClaraClosingStopRequest): Promise<ClaraClosingWork> => {
    if (typeof options.stopClosing === 'function') return options.stopClosing(input)
    const next = stepAt(options.stopClosing ?? [work()], stopIndex)
    stopIndex += 1
    if (next instanceof Error) throw next
    return next
  })
  const client: CloseWarningClient = {
    thread: {
      closing: () => closing(),
      stopClosing: (input) => stopClosing(input),
    },
  }
  return { client, closing, stopClosing }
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
  it('finishes immediately when the preference leaves work running', async () => {
    const { client, closing } = fakeClient({
      closing: [work({ threads: [thread('a')] })],
    })
    const { controller, calls, states } = setup({ preference: 'leave', client })

    await controller.handleCloseRequest(1)

    expect(closing).not.toHaveBeenCalled()
    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(states).toEqual([])
  })

  it('finishes immediately when no hub client is available', async () => {
    const { controller, calls, states } = setup({ preference: 'ask', client: null })

    await controller.handleCloseRequest(2)

    expect(calls).toEqual(['acknowledge:2', 'finish:2'])
    expect(states).toEqual([])
  })

  it('finishes immediately when fetching closing work fails', async () => {
    const { client } = fakeClient({ closing: [new Error('hub offline')] })
    const { controller, calls, states } = setup({ client })

    await controller.handleCloseRequest(3)

    expect(calls).toEqual(['acknowledge:3', 'finish:3'])
    expect(states).toEqual([])
  })

  it('finishes immediately when nothing is running', async () => {
    const { client } = fakeClient({ closing: [work()] })
    const { controller, calls, states } = setup({ client })

    await controller.handleCloseRequest(4)

    expect(calls).toEqual(['acknowledge:4', 'finish:4'])
    expect(states).toEqual([])
  })

  it('shows the prompt with thread, subthread, and background counts', async () => {
    const { client } = fakeClient({
      closing: [
        work({
          threads: [thread('a'), thread('sub', { parentID: 'a', rootThreadID: 'a' }), thread('b')],
          background: [background('a', 'cmd', true), background('a', 'agent', false, 'agent')],
        }),
      ],
    })
    const { controller, calls, states } = setup({ client })

    await controller.handleCloseRequest(5)

    expect(calls).toEqual(['acknowledge:5'])
    expect(states).toEqual([
      {
        requestId: 5,
        initial: { threads: 3, stoppableBackground: 1, unstoppableBackground: 1 },
        remaining: null,
        dontAskAgain: false,
        automatic: false,
        ending: false,
      },
    ])
    expect(controller.getState()?.initial).toEqual({
      threads: 3,
      stoppableBackground: 1,
      unstoppableBackground: 1,
    })
  })
})

describe('close warning prompt actions', () => {
  async function openPrompt(
    options: {
      preference?: CloseBehavior
      closing?: Array<FakeStep<ClaraClosingWork>>
      stopClosing?: Array<FakeStep<ClaraClosingWork>>
    } = {}
  ) {
    const { client, closing, stopClosing } = fakeClient({
      closing: options.closing ?? [work({ threads: [thread('a')] })],
      stopClosing: options.stopClosing ?? [work()],
    })
    const context = setup({ preference: options.preference ?? 'ask', client })
    await context.controller.handleCloseRequest(1)
    return { ...context, closing, stopClosing }
  }

  it('cancels without closing or changing the preference', async () => {
    const context = await openPrompt()
    context.controller.setDontAskAgain(true)

    context.controller.cancel()

    expect(context.calls).toEqual(['acknowledge:1', 'cancel:1'])
    expect(context.preference.behavior).toBe('ask')
    expect(context.controller.getState()).toBeNull()
  })

  it('closes keeping work running and persists only a checked preference', async () => {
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

  it('ignores a duplicate close request while a fetch or dialog is active', async () => {
    let resolveClosing: ((value: ClaraClosingWork) => void) | undefined
    const closing = vi.fn(
      () =>
        new Promise<ClaraClosingWork>((resolve) => {
          resolveClosing = resolve
        })
    )
    const stopClosing = vi.fn()
    const client = { thread: { closing, stopClosing } } as unknown as CloseWarningClient
    const { controller, calls, states } = setup({ client })

    const first = controller.handleCloseRequest(1)
    await controller.handleCloseRequest(2)
    expect(calls).toEqual(['acknowledge:1'])

    resolveClosing?.(work({ threads: [thread('a')] }))
    await first

    expect(closing).toHaveBeenCalledOnce()
    expect(states).toHaveLength(1)
    expect(states[0]?.requestId).toBe(1)

    await controller.handleCloseRequest(3)
    expect(closing).toHaveBeenCalledOnce()
    expect(states).toHaveLength(1)
  })

  it('does not emit state after unmount', async () => {
    let resolveClosing: ((value: ClaraClosingWork) => void) | undefined
    const closing = vi.fn(
      () =>
        new Promise<ClaraClosingWork>((resolve) => {
          resolveClosing = resolve
        })
    )
    const client = {
      thread: { closing, stopClosing: vi.fn() },
    } as unknown as CloseWarningClient
    const { controller, calls, states } = setup({ client })

    const pending = controller.handleCloseRequest(1)
    controller.dispose()
    resolveClosing?.(work({ threads: [thread('a')] }))
    await pending

    expect(states).toEqual([])
    expect(calls).toEqual(['acknowledge:1'])
  })
})

describe('close warning stop flow', () => {
  it('stops every thread and stoppable background job, then closes and saves end', async () => {
    const initial = work({
      threads: [thread('a'), thread('sub', { parentID: 'a', rootThreadID: 'a' })],
      background: [background('a', 'cmd', true), background('a', 'agent', false, 'agent')],
    })
    let resolveStop: ((value: ClaraClosingWork) => void) | undefined
    const { client, closing, stopClosing } = fakeClient({
      closing: [initial, initial],
      stopClosing: () =>
        new Promise<ClaraClosingWork>((resolve) => {
          resolveStop = resolve
        }),
    })
    const { controller, calls, preference } = setup({ client })
    await controller.handleCloseRequest(1)
    controller.setDontAskAgain(true)

    const ending = controller.endThreads()
    await vi.waitFor(() => expect(stopClosing).toHaveBeenCalledOnce())

    expect(closing).toHaveBeenCalledTimes(2)
    expect(stopClosing).toHaveBeenCalledWith({
      threads: ['a', 'sub'],
      background: [{ threadID: 'a', workID: 'cmd' }],
    })
    expect(controller.getState()?.ending).toBe(true)
    expect(calls).toEqual(['acknowledge:1'])

    resolveStop?.(work())
    await ending

    expect(calls).toEqual(['acknowledge:1', 'save:end', 'finish:1'])
    expect(preference.behavior).toBe('end')
    expect(controller.getState()).toBeNull()
  })

  it('keeps the dialog open with remaining threads and does not save the preference', async () => {
    const initial = work({ threads: [thread('a'), thread('b')] })
    const { client, stopClosing } = fakeClient({
      closing: [initial, initial],
      stopClosing: [work({ threads: [thread('b')] })],
    })
    const { controller, calls, preference } = setup({ client })
    await controller.handleCloseRequest(1)
    controller.setDontAskAgain(true)

    await controller.endThreads()

    expect(stopClosing).toHaveBeenCalledWith({ threads: ['a', 'b'], background: [] })
    expect(controller.getState()).toEqual({
      requestId: 1,
      initial: { threads: 2, stoppableBackground: 0, unstoppableBackground: 0 },
      remaining: { threads: 1, stoppableBackground: 0, unstoppableBackground: 0 },
      dontAskAgain: true,
      automatic: false,
      ending: false,
    })
    expect(calls).toEqual(['acknowledge:1'])
    expect(preference.behavior).toBe('ask')
  })

  it('keeps the dialog open with remaining stoppable background work', async () => {
    const initial = work({ background: [background('a', 'cmd', true)] })
    const { client } = fakeClient({
      closing: [initial, initial],
      stopClosing: [work({ background: [background('a', 'cmd', true)] })],
    })
    const { controller, calls } = setup({ client })
    await controller.handleCloseRequest(1)

    await controller.endThreads()

    expect(controller.getState()?.remaining).toEqual({
      threads: 0,
      stoppableBackground: 1,
      unstoppableBackground: 0,
    })
    expect(calls).toEqual(['acknowledge:1'])
  })

  it('treats remaining stoppable and non-stoppable work as retryable failure', async () => {
    const initial = work({
      threads: [thread('a')],
      background: [background('a', 'agent', false, 'agent')],
    })
    const { client } = fakeClient({
      closing: [initial, initial],
      stopClosing: [
        work({
          threads: [thread('a')],
          background: [background('a', 'agent', false, 'agent')],
        }),
      ],
    })
    const { controller } = setup({ client })
    await controller.handleCloseRequest(1)

    await controller.endThreads()

    expect(controller.getState()?.remaining).toEqual({
      threads: 1,
      stoppableBackground: 0,
      unstoppableBackground: 1,
    })
  })

  it('re-fetches fresh work on retry and stops newly started work', async () => {
    const { client, closing, stopClosing } = fakeClient({
      closing: [
        work({ threads: [thread('a')] }),
        work({ threads: [thread('a')] }),
        work({ threads: [thread('b')] }),
        work({ threads: [thread('b')] }),
        work(),
      ],
      stopClosing: [work({ threads: [thread('b')] }), work()],
    })
    const { controller, calls } = setup({ client })
    await controller.handleCloseRequest(1)

    await controller.endThreads()
    expect(controller.getState()?.remaining).toEqual({
      threads: 1,
      stoppableBackground: 0,
      unstoppableBackground: 0,
    })

    await controller.endThreads()

    expect(closing).toHaveBeenCalledTimes(3)
    expect(stopClosing.mock.calls).toEqual([
      [{ threads: ['a'], background: [] }],
      [{ threads: ['b'], background: [] }],
    ])
    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(controller.getState()).toBeNull()
  })

  it('does not call stopClosing when the fresh fetch fails and reports the snapshot', async () => {
    const initial = work({ threads: [thread('a'), thread('b')] })
    const { client, stopClosing } = fakeClient({
      closing: [initial, new Error('offline')],
    })
    const { controller, calls } = setup({ client })
    await controller.handleCloseRequest(1)

    await controller.endThreads()

    expect(stopClosing).not.toHaveBeenCalled()
    expect(controller.getState()?.remaining).toEqual({
      threads: 2,
      stoppableBackground: 0,
      unstoppableBackground: 0,
    })
    expect(calls).toEqual(['acknowledge:1'])
  })

  it('keeps snapshot counts when stopClosing rejects', async () => {
    const initial = work({
      threads: [thread('a')],
      background: [background('a', 'cmd', true)],
    })
    const { client } = fakeClient({
      closing: [initial, initial],
      stopClosing: [new Error('stop failed')],
    })
    const { controller, calls, preference } = setup({ client })
    await controller.handleCloseRequest(1)
    controller.setDontAskAgain(true)

    await controller.endThreads()

    expect(controller.getState()?.remaining).toEqual({
      threads: 1,
      stoppableBackground: 1,
      unstoppableBackground: 0,
    })
    expect(calls).toEqual(['acknowledge:1'])
    expect(preference.behavior).toBe('ask')
  })

  it('closes anyway with the checkbox applied after a failure', async () => {
    const initial = work({ threads: [thread('a')] })
    const { client } = fakeClient({
      closing: [initial, initial],
      stopClosing: [new Error('stop failed')],
    })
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

  it('shows advisory for only non-stoppable background work and closes without retry', async () => {
    const initial = work({
      threads: [thread('a')],
      background: [background('a', 'agent', false, 'agent')],
    })
    const { client, stopClosing } = fakeClient({
      closing: [initial, initial],
      stopClosing: [work({ background: [background('a', 'agent', false, 'agent')] })],
    })
    const { controller, calls, preference } = setup({ client })
    await controller.handleCloseRequest(1)
    controller.setDontAskAgain(true)

    await controller.endThreads()

    expect(stopClosing).toHaveBeenCalledWith({ threads: ['a'], background: [] })
    expect(controller.getState()).toEqual({
      requestId: 1,
      initial: { threads: 1, stoppableBackground: 0, unstoppableBackground: 1 },
      remaining: { threads: 0, stoppableBackground: 0, unstoppableBackground: 1 },
      dontAskAgain: true,
      automatic: false,
      ending: false,
    })
    expect(calls).toEqual(['acknowledge:1'])
    expect(preference.behavior).toBe('ask')

    controller.closeAdvisory()

    expect(calls).toEqual(['acknowledge:1', 'save:end', 'finish:1'])
    expect(preference.behavior).toBe('end')
    expect(controller.getState()).toBeNull()
  })

  it('does not change the preference when closing advisory without the checkbox', async () => {
    const initial = work({ background: [background('a', 'agent', false, 'agent')] })
    const { client } = fakeClient({
      closing: [initial, initial],
      stopClosing: [initial],
    })
    const { controller, calls, preference } = setup({ client })
    await controller.handleCloseRequest(1)

    await controller.endThreads()
    expect(controller.getState()?.remaining).toEqual({
      threads: 0,
      stoppableBackground: 0,
      unstoppableBackground: 1,
    })

    controller.closeAdvisory()

    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(preference.behavior).toBe('ask')
  })

  it('shows advisory after a retry ends with only non-stoppable work', async () => {
    const backgroundJob = background('a', 'agent', false, 'agent')
    const initial = work({ threads: [thread('a')] })
    const { client } = fakeClient({
      closing: [initial, initial, initial, work({ background: [backgroundJob] })],
      stopClosing: [work({ threads: [thread('a')] }), work({ background: [backgroundJob] })],
    })
    const { controller, calls } = setup({ client })
    await controller.handleCloseRequest(1)

    await controller.endThreads()
    expect(controller.getState()?.remaining?.threads).toBe(1)

    await controller.endThreads()

    expect(controller.getState()?.remaining).toEqual({
      threads: 0,
      stoppableBackground: 0,
      unstoppableBackground: 1,
    })
    expect(calls).toEqual(['acknowledge:1'])
  })
})

describe('close warning automatic end', () => {
  it('stops all work and closes without a choice', async () => {
    const initial = work({
      threads: [thread('a')],
      background: [background('a', 'cmd', true)],
    })
    const { client, stopClosing } = fakeClient({
      closing: [initial, initial],
      stopClosing: [work()],
    })
    const { controller, calls, states } = setup({ preference: 'end', client })

    await controller.handleCloseRequest(1)

    expect(stopClosing).toHaveBeenCalledWith({
      threads: ['a'],
      background: [{ threadID: 'a', workID: 'cmd' }],
    })
    expect(states.some((state) => state?.automatic && state.ending)).toBe(true)
    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(controller.getState()).toBeNull()
  })

  it('closes when nothing is running or no client is available', async () => {
    for (const client of [fakeClient({ closing: [work()] }).client, null]) {
      const { controller, calls, states } = setup({ preference: 'end', client })
      await controller.handleCloseRequest(1)
      expect(calls).toEqual(['acknowledge:1', 'finish:1'])
      expect(states).toEqual([])
    }
  })

  it('stays open after a failure and leaves running for that close only', async () => {
    const initial = work({ threads: [thread('a')] })
    const { client } = fakeClient({
      closing: [initial, initial],
      stopClosing: [work({ threads: [thread('a')] })],
    })
    const { controller, calls, preference } = setup({ preference: 'end', client })

    await controller.handleCloseRequest(1)

    expect(controller.getState()).toMatchObject({
      automatic: true,
      ending: false,
      remaining: { threads: 1, stoppableBackground: 0, unstoppableBackground: 0 },
    })
    expect(calls).toEqual(['acknowledge:1'])

    controller.closeAnyway()
    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(preference.behavior).toBe('end')
  })

  it('shows advisory instead of closing when only non-stoppable work remains', async () => {
    const backgroundJob = background('a', 'agent', false, 'agent')
    const initial = work({
      threads: [thread('a')],
      background: [backgroundJob],
    })
    const { client } = fakeClient({
      closing: [initial, initial],
      stopClosing: [work({ background: [backgroundJob] })],
    })
    const { controller, calls, preference } = setup({ preference: 'end', client })

    await controller.handleCloseRequest(1)

    expect(controller.getState()).toEqual({
      requestId: 1,
      initial: { threads: 1, stoppableBackground: 0, unstoppableBackground: 1 },
      remaining: { threads: 0, stoppableBackground: 0, unstoppableBackground: 1 },
      dontAskAgain: false,
      automatic: true,
      ending: false,
    })
    expect(calls).toEqual(['acknowledge:1'])

    controller.closeAdvisory()

    expect(calls).toEqual(['acknowledge:1', 'finish:1'])
    expect(preference.behavior).toBe('end')
    expect(controller.getState()).toBeNull()
  })

  it('shows advisory for non-stoppable background found at prompt time', async () => {
    const initial = work({ background: [background('a', 'agent', false, 'agent')] })
    const { client, stopClosing } = fakeClient({
      closing: [initial, initial],
    })
    const { controller, calls } = setup({ preference: 'end', client })

    await controller.handleCloseRequest(1)

    expect(stopClosing).not.toHaveBeenCalled()
    expect(controller.getState()).toMatchObject({
      automatic: true,
      remaining: { threads: 0, stoppableBackground: 0, unstoppableBackground: 1 },
    })
    expect(calls).toEqual(['acknowledge:1'])
  })
})

describe('stopClosingWork', () => {
  it('counts the work the hub returns after stopping', async () => {
    const { client, stopClosing } = fakeClient({
      closing: [work({ threads: [thread('a')], background: [background('a', 'cmd', true)] })],
      stopClosing: [
        work({
          threads: [thread('b')],
          background: [background('a', 'agent', false, 'agent')],
        }),
      ],
    })

    await expect(
      stopClosingWork(client, { threads: 1, stoppableBackground: 1, unstoppableBackground: 0 })
    ).resolves.toEqual({
      ok: true,
      remaining: { threads: 1, stoppableBackground: 0, unstoppableBackground: 1 },
    })
    expect(stopClosing).toHaveBeenCalledOnce()
  })

  it('returns the fallback without stopping when fresh work fails to load', async () => {
    const { client, stopClosing } = fakeClient({ closing: [new Error('offline')] })
    const fallback = { threads: 2, stoppableBackground: 0, unstoppableBackground: 0 }

    await expect(stopClosingWork(client, fallback)).resolves.toEqual({
      ok: false,
      remaining: fallback,
    })
    expect(stopClosing).not.toHaveBeenCalled()
  })

  it('skips the stop call when only non-stoppable work remains', async () => {
    const { client, stopClosing } = fakeClient({
      closing: [
        work({
          background: [background('a', 'agent', false, 'agent')],
        }),
      ],
    })

    await expect(
      stopClosingWork(client, { threads: 0, stoppableBackground: 0, unstoppableBackground: 1 })
    ).resolves.toEqual({
      ok: true,
      remaining: { threads: 0, stoppableBackground: 0, unstoppableBackground: 1 },
    })
    expect(stopClosing).not.toHaveBeenCalled()
  })

  it('counts background work by stoppability', () => {
    expect(
      countCloseWarningWork(
        work({
          threads: [thread('a'), thread('b')],
          background: [
            background('a', 'one', true),
            background('a', 'two', false),
            background('b', 'three', true),
          ],
        })
      )
    ).toEqual({ threads: 2, stoppableBackground: 2, unstoppableBackground: 1 })
  })
})
