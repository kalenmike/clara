import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))

import { desktopProvider, desktopVoiceApps } from './desktop-provider'

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

let invoke: ReturnType<typeof vi.fn>
let replies: Record<string, () => Promise<unknown>>

const commands = () => invoke.mock.calls.map(([command]) => command as string)

function begin() {
  const onListening = vi.fn()
  const onDone = vi.fn()
  const session = desktopProvider('hex').start({ onListening, onDone })
  return { session, onListening, onDone }
}

beforeEach(() => {
  replies = {}
  invoke = vi.fn((command: string) => replies[command]?.() ?? Promise.resolve(undefined))
  vi.stubGlobal('window', { __TAURI__: { core: { invoke } } })
})

afterEach(() => vi.unstubAllGlobals())

describe('desktop dictation', () => {
  it('returns the transcript after a stop', async () => {
    replies.dictation_stop = async () => 'hello there'
    const { session, onListening, onDone } = begin()
    await settle()
    expect(onListening).toHaveBeenCalledOnce()
    session.stop()
    await settle()
    expect(invoke).toHaveBeenCalledWith('dictation_stop', { app: 'hex' })
    expect(onDone).toHaveBeenCalledExactlyOnceWith({ text: 'hello there' })
  })

  it('waits for the app to start before stopping or cancelling it', async () => {
    let ready = () => {}
    replies.dictation_start = () => new Promise<void>((resolve) => (ready = resolve))
    const stopped = begin()
    stopped.session.stop()
    await settle()
    expect(commands()).toEqual(['dictation_start'])
    ready()
    await settle()
    expect(commands()).toEqual(['dictation_start', 'dictation_stop'])

    invoke.mockClear()
    const cancelled = begin()
    cancelled.session.cancel()
    ready()
    await settle()
    expect(commands()).toEqual(['dictation_start', 'dictation_cancel'])
    expect(cancelled.onDone).not.toHaveBeenCalled()
  })

  it("shows the app's reason and leaves its recording alone when it cannot start", async () => {
    replies.dictation_start = () =>
      Promise.reject({ code: 'busy', message: 'Hex is already recording.' })
    const { session, onListening, onDone } = begin()
    await settle()
    session.stop()
    session.cancel()
    await settle()
    expect(onListening).not.toHaveBeenCalled()
    expect(onDone).toHaveBeenCalledOnce()
    expect(onDone.mock.calls[0]?.[0].error.message).toBe('Hex is already recording.')
    expect(commands()).toEqual(['dictation_start'])
  })

  it('reads and changes the microphone in the app', async () => {
    replies.dictation_microphones = async () => ({ selected: 'Desk mic', names: ['Webcam'] })
    const provider = desktopProvider('hex')
    await expect(provider.microphones()).resolves.toEqual({
      items: [{ id: 'Webcam', label: 'Webcam' }],
      selected: { id: 'Desk mic', label: 'Desk mic' },
    })
    await provider.selectMicrophone?.(null)
    expect(invoke).toHaveBeenLastCalledWith('dictation_set_microphone', { app: 'hex', name: null })
  })

  it('is unavailable without the shell', async () => {
    vi.stubGlobal('window', {})
    expect(desktopProvider('hex').supported()).toBe(false)
    await expect(desktopVoiceApps()).rejects.toMatchObject({ code: 'unsupported' })
  })
})
