import { describe, expect, it, vi } from 'vitest'
import { ClaraApiError, type ClaraClient, type VoiceSpeechEvent } from '@clara/sdk'
import { hubSpeechProvider } from './hub-provider'
import type { SpeechCapabilities, SpeechSessionEvent } from './provider'

const CAPS: SpeechCapabilities = {
  backend: { id: 'blab', name: 'Blab', description: 'Speaks on the hub computer.' },
  voices: [{ id: 'voice-1', name: 'Voice One', language: 'en' }],
  defaultVoice: 'voice-1',
  speed: { min: 0.5, max: 2, default: 1 },
  sampleRate: 24_000,
  outputs: ['device', 'stream'],
  audioFormat: { encoding: 'f32le', sampleRate: 24_000, channels: 1 },
}

function fakeClient() {
  const capabilities = vi.fn(async () => CAPS)
  const stop = vi.fn(async () => ({ stopped: true }))
  const speech = vi.fn()
  const client = {
    voice: { capabilities, speech, stop },
  }
  return { client: client as unknown as ClaraClient, capabilities, speech, stop }
}

function asyncEvents(events: readonly VoiceSpeechEvent[]): AsyncIterable<VoiceSpeechEvent> {
  return (async function* () {
    for (const event of events) yield event
  })()
}

const started: VoiceSpeechEvent = {
  type: 'started',
  utteranceId: 'utterance-1',
  output: 'stream',
  sampleRate: 24_000,
  format: 'f32le',
  channels: 1,
}
const segment: VoiceSpeechEvent = {
  type: 'segment',
  utteranceId: 'utterance-1',
  index: 0,
  text: 'Hello',
  start: 0,
  duration: 0.4,
  sourceStart: 0,
  sourceEnd: 5,
  words: [{ text: 'Hello', start: 0, end: 0.4, startOffset: 0, endOffset: 5 }],
}
const audio: VoiceSpeechEvent = {
  type: 'audio',
  utteranceId: 'utterance-1',
  seq: 0,
  timestamp: 0,
  encoding: 'f32le',
  sampleRate: 24_000,
  channels: 1,
  data: 'AAAA',
}

describe('hub speech provider', () => {
  it('is unavailable without a bound client', () => {
    expect(hubSpeechProvider(undefined)).toBeUndefined()
    expect(hubSpeechProvider(null)).toBeUndefined()
  })

  it('checks capabilities through the active client and maps API failures', async () => {
    const { client, capabilities } = fakeClient()
    const provider = hubSpeechProvider(client)
    await expect(provider?.check()).resolves.toEqual(CAPS)
    expect(capabilities).toHaveBeenCalledOnce()

    capabilities.mockRejectedValueOnce(
      new ClaraApiError(503, 'voice_not_configured', 'Set up Blab on the hub first.')
    )
    await expect(provider?.check()).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Set up Blab on the hub first.',
    })

    capabilities.mockRejectedValueOnce(new ClaraApiError(503, 'voice_unavailable', 'Down.'))
    await expect(provider?.check()).rejects.toMatchObject({ code: 'unavailable', message: 'Down.' })

    capabilities.mockRejectedValueOnce(
      new ClaraApiError(502, 'voice_unauthorized', 'Token rejected.')
    )
    await expect(provider?.check()).rejects.toMatchObject({ code: 'service' })

    capabilities.mockRejectedValueOnce(new ClaraApiError(503, 'voice_not_ready', 'Starting.'))
    await expect(provider?.check()).rejects.toMatchObject({ code: 'service' })

    capabilities.mockRejectedValueOnce(new ClaraApiError(400, 'voice_unsupported_output', 'No.'))
    await expect(provider?.check()).rejects.toMatchObject({ code: 'unsupported' })

    capabilities.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(provider?.check()).rejects.toMatchObject({ code: 'network' })
  })

  it('collects append text and submits the finalized utterance once on end', async () => {
    const { client, speech } = fakeClient()
    const events = [started, segment, audio, { type: 'ended', utteranceId: 'utterance-1' } as const]
    speech.mockReturnValue(asyncEvents(events))
    const onEvent = vi.fn<(event: SpeechSessionEvent) => void>()
    const provider = hubSpeechProvider(client)
    const session = provider!.start({
      utteranceId: 'utterance-1',
      voice: 'voice-1',
      speed: 1.25,
      output: 'stream',
      onEvent,
    })

    await session.append('Hello ')
    await session.append('world')
    expect(speech).not.toHaveBeenCalled()
    await session.end()

    expect(speech).toHaveBeenCalledOnce()
    expect(speech).toHaveBeenCalledWith(
      {
        utteranceId: 'utterance-1',
        text: 'Hello world',
        voice: 'voice-1',
        speed: 1.25,
        output: 'stream',
      },
      { signal: expect.any(AbortSignal) }
    )
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual([
      'started',
      'segment',
      'audio',
      'ended',
    ])
    expect(onEvent).toHaveBeenNthCalledWith(1, {
      type: 'started',
      output: 'stream',
      sampleRate: 24_000,
      format: 'f32le',
      channels: 1,
    })
    expect(onEvent).toHaveBeenNthCalledWith(2, {
      type: 'segment',
      index: 0,
      text: 'Hello',
      start: 0,
      duration: 0.4,
      sourceStart: 0,
      sourceEnd: 5,
      words: [{ text: 'Hello', start: 0, end: 0.4, startOffset: 0, endOffset: 5 }],
    })
    expect(onEvent).toHaveBeenNthCalledWith(3, {
      type: 'audio',
      seq: 0,
      timestamp: 0,
      encoding: 'f32le',
      sampleRate: 24_000,
      channels: 1,
      data: 'AAAA',
    })
    expect(onEvent).toHaveBeenNthCalledWith(4, { type: 'ended' })
  })

  it('ignores events for another utterance and maps terminal errors and cancellation', async () => {
    const { client, speech } = fakeClient()
    speech.mockReturnValue(
      asyncEvents([
        { ...started, utteranceId: 'other' },
        { type: 'cancelled', utteranceId: 'utterance-1' },
        { type: 'error', utteranceId: 'utterance-1', code: 'busy', message: 'Busy.' },
      ])
    )
    const onEvent = vi.fn<(event: SpeechSessionEvent) => void>()
    const session = hubSpeechProvider(client)!.start({
      utteranceId: 'utterance-1',
      voice: 'voice-1',
      speed: 1,
      output: 'device',
      onEvent,
    })
    await session.append('Hi')
    await session.end()

    expect(onEvent).toHaveBeenCalledTimes(2)
    expect(onEvent).toHaveBeenNthCalledWith(1, { type: 'cancelled' })
    expect(onEvent).toHaveBeenNthCalledWith(2, {
      type: 'error',
      error: expect.objectContaining({ code: 'busy', message: 'Busy.' }),
    })

    speech.mockReturnValueOnce(
      asyncEvents([
        { type: 'error', utteranceId: 'utterance-1', code: 'voice_not_ready', message: 'Wait.' },
      ])
    )
    const second = hubSpeechProvider(client)!.start({
      utteranceId: 'utterance-1',
      voice: 'voice-1',
      speed: 1,
      output: 'device',
      onEvent,
    })
    await second.append('Hi')
    await second.end()
    expect(onEvent).toHaveBeenLastCalledWith({
      type: 'error',
      error: expect.objectContaining({ code: 'service', message: 'Wait.' }),
    })
  })

  it('maps an API request failure to a typed error', async () => {
    const { client, speech } = fakeClient()
    speech.mockImplementation(() => ({
      [Symbol.asyncIterator]: () => ({
        next: () =>
          Promise.reject(new ClaraApiError(503, 'voice_unavailable', 'Blab is not running.')),
      }),
    }))
    const session = hubSpeechProvider(client)!.start({
      utteranceId: 'utterance-1',
      voice: 'voice-1',
      speed: 1,
      output: 'device',
      onEvent: vi.fn(),
    })
    await session.append('Hi')
    await expect(session.end()).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Blab is not running.',
    })
  })

  it('stops by aborting the stream and asking the hub to stop even before end', async () => {
    const { client, speech, stop } = fakeClient()
    const onEvent = vi.fn()
    const session = hubSpeechProvider(client)!.start({
      utteranceId: 'utterance-1',
      voice: 'voice-1',
      speed: 1,
      output: 'device',
      onEvent,
    })

    await session.append('Hello')
    await session.stop()
    expect(stop).toHaveBeenCalledWith({ utteranceId: 'utterance-1' })
    expect(speech).not.toHaveBeenCalled()
    await session.end()
    expect(speech).not.toHaveBeenCalled()
    expect(onEvent).not.toHaveBeenCalled()

    stop.mockRejectedValueOnce(new Error('hub closed'))
    const second = hubSpeechProvider(client)!.start({
      utteranceId: 'utterance-2',
      voice: 'voice-1',
      speed: 1,
      output: 'device',
      onEvent,
    })
    await expect(second.stop()).resolves.toBeUndefined()
  })

  it('aborts an in-flight stream and ignores late events and errors on stop', async () => {
    const { client, speech, stop } = fakeClient()
    let signal: AbortSignal | undefined
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    speech.mockImplementation((_input: unknown, options: { signal?: AbortSignal }) => ({
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          signal = options.signal
          await pending
          return { value: started, done: false }
        },
        return: async () => {
          release()
          return { value: undefined, done: true }
        },
      }),
    }))
    const onEvent = vi.fn()
    const session = hubSpeechProvider(client)!.start({
      utteranceId: 'utterance-1',
      voice: 'voice-1',
      speed: 1,
      output: 'stream',
      onEvent,
    })
    await session.append('Hello')
    const endPromise = session.end()
    await vi.waitFor(() => expect(speech).toHaveBeenCalledOnce())
    await session.stop()
    expect(signal?.aborted).toBe(true)
    expect(stop).toHaveBeenCalledWith({ utteranceId: 'utterance-1' })
    release()
    await endPromise
    expect(onEvent).not.toHaveBeenCalled()
  })
})
