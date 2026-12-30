import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ desktop: true }))
vi.mock('@/lib/runtime', () => ({
  get isDesktop() {
    return runtime.desktop
  },
}))

import {
  acknowledgeCloseRequest,
  cancelCloseRequest,
  finishClose,
  parseCloseRequestPayload,
  setCloseGuard,
  subscribeCloseRequests,
} from './desktop-close-bridge'

function installWindow(
  options: { invoke?: ReturnType<typeof vi.fn>; listen?: ReturnType<typeof vi.fn> } = {}
) {
  vi.stubGlobal('window', {
    __TAURI__:
      options.invoke || options.listen
        ? {
            core: options.invoke ? { invoke: options.invoke } : undefined,
            event: options.listen ? { listen: options.listen } : undefined,
          }
        : undefined,
  })
}

beforeEach(() => {
  runtime.desktop = true
  installWindow()
})

afterEach(() => {
  runtime.desktop = true
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('desktop close bridge commands', () => {
  it('invokes the shell commands with the shared argument names', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    installWindow({ invoke })

    await expect(setCloseGuard(true)).resolves.toBe(true)
    await expect(acknowledgeCloseRequest(7)).resolves.toBe(true)
    await expect(cancelCloseRequest(8)).resolves.toBe(true)
    await expect(finishClose(9)).resolves.toBe(true)

    expect(invoke.mock.calls).toEqual([
      ['set_close_guard', { enabled: true }],
      ['acknowledge_close_request', { requestId: 7 }],
      ['cancel_close_request', { requestId: 8 }],
      ['finish_close', { requestId: 9 }],
    ])
  })

  it('is inert without Tauri, in the web build, and when commands fail', async () => {
    installWindow()
    await expect(setCloseGuard(true)).resolves.toBe(false)
    await expect(finishClose(1)).resolves.toBe(false)

    const invoke = vi.fn().mockRejectedValue(new Error('shell unavailable'))
    installWindow({ invoke })
    await expect(acknowledgeCloseRequest(2)).resolves.toBe(false)

    runtime.desktop = false
    await expect(setCloseGuard(true)).resolves.toBe(false)
    expect(invoke).toHaveBeenCalledOnce()
  })
})

describe('desktop close request listener', () => {
  it('parses only finite numeric request IDs', () => {
    expect(parseCloseRequestPayload({ requestId: 4 })).toBe(4)
    expect(parseCloseRequestPayload({ requestId: '4' })).toBeNull()
    expect(parseCloseRequestPayload({ requestId: Number.NaN })).toBeNull()
    expect(parseCloseRequestPayload(null)).toBeNull()
    expect(parseCloseRequestPayload([])).toBeNull()
  })

  it('subscribes to close requests, ignores malformed payloads, and cleans up', async () => {
    let callback: ((event: { payload: unknown }) => void) | undefined
    const unlisten = vi.fn().mockResolvedValue(undefined)
    const listen = vi.fn((_event: string, handler: (event: { payload: unknown }) => void) => {
      callback = handler
      return Promise.resolve(unlisten)
    })
    installWindow({ listen })
    const handler = vi.fn()

    const stop = subscribeCloseRequests(handler)
    await vi.waitFor(() =>
      expect(listen).toHaveBeenCalledWith('clara-close-requested', expect.any(Function))
    )
    callback?.({ payload: { requestId: 12 } })
    callback?.({ payload: { requestId: 'bad' } })
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith(12)

    stop()
    expect(unlisten).toHaveBeenCalledOnce()
  })

  it('unsubscribes immediately if disposed before listen resolves', async () => {
    const unlisten = vi.fn().mockResolvedValue(undefined)
    let resolveListen: ((value: () => Promise<void>) => void) | undefined
    const listen = vi.fn(
      () =>
        new Promise<() => Promise<void>>((resolve) => {
          resolveListen = resolve
        })
    )
    installWindow({ listen })

    const stop = subscribeCloseRequests(vi.fn())
    stop()
    resolveListen?.(unlisten)
    await vi.waitFor(() => expect(unlisten).toHaveBeenCalledOnce())
  })

  it('is inert without listen or in the web build', () => {
    installWindow()
    expect(typeof subscribeCloseRequests(vi.fn())).toBe('function')

    const listen = vi.fn()
    installWindow({ listen })
    runtime.desktop = false
    const stop = subscribeCloseRequests(vi.fn())
    stop()
    expect(listen).not.toHaveBeenCalled()
  })
})
