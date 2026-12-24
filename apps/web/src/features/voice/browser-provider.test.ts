import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { browserProvider, speechServiceOwner } from './browser-provider'

class FakeRecognition {
  static instances: FakeRecognition[] = []
  static choosesTracks = false
  lang = ''
  continuous = false
  interimResults = false
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onresult: ((event: { results: { transcript: string }[][] }) => void) | null = null
  start = vi.fn((track?: unknown) => {
    if (FakeRecognition.choosesTracks && track && !(track instanceof FakeTrack)) {
      throw new TypeError('not a track')
    }
  })
  stop = vi.fn()
  abort = vi.fn()

  constructor() {
    FakeRecognition.instances.push(this)
  }

  hear(...phrases: string[]) {
    this.onresult?.({ results: phrases.map((transcript) => [{ transcript }]) })
  }
}

class FakeTrack {
  stop = vi.fn()
}

let track: FakeTrack
let getUserMedia: ReturnType<typeof vi.fn>

const latest = () => FakeRecognition.instances.at(-1)!

function begin(microphone?: string) {
  const onListening = vi.fn()
  const onDone = vi.fn()
  const session = browserProvider.start({ microphone, onListening, onDone })
  return { session, onListening, onDone }
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeRecognition.instances = []
  FakeRecognition.choosesTracks = false
  track = new FakeTrack()
  getUserMedia = vi.fn(async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }))
  vi.stubGlobal('window', { isSecureContext: true, webkitSpeechRecognition: FakeRecognition })
  vi.stubGlobal('navigator', {
    language: 'en-US',
    userAgent: 'Chrome/140',
    mediaDevices: { getUserMedia },
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('browser voice session', () => {
  it('returns revised results once', () => {
    const { session, onListening, onDone } = begin()
    latest().onstart?.()
    latest().hear('hello wor')
    latest().hear('hello', ' world')
    session.stop()
    latest().onend?.()

    expect(onListening).toHaveBeenCalledOnce()
    expect(onDone).toHaveBeenCalledExactlyOnceWith({ text: 'hello world' })
  })

  it('carries on after a pause and ends on silence', () => {
    const { onDone } = begin()
    latest().onstart?.()
    latest().hear('first')
    latest().onend?.()
    expect(latest().start).toHaveBeenCalledTimes(2)
    expect(onDone).not.toHaveBeenCalled()

    latest().onerror?.({ error: 'no-speech' })
    latest().onend?.()
    expect(onDone).toHaveBeenCalledExactlyOnceWith({ text: 'first' })
  })

  it('keeps the words heard before an error', () => {
    const { onDone } = begin()
    latest().hear('half a')
    latest().onerror?.({ error: 'network' })
    latest().onend?.()
    expect(onDone.mock.calls[0]?.[0]).toMatchObject({ text: 'half a', error: { code: 'network' } })
  })

  it('finishes when the browser never delivers its end event', () => {
    const { session, onDone } = begin()
    latest().hear('still here')
    session.stop()
    vi.advanceTimersByTime(2_000)
    expect(onDone).toHaveBeenCalledExactlyOnceWith({ text: 'still here' })
  })

  it('cancels without reporting a result', () => {
    const { session, onDone } = begin()
    latest().hear('kept')
    expect(session.cancel()).toBe('kept')
    expect(latest().abort).toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('records from the chosen microphone and releases it', async () => {
    const { session, onDone } = begin('mic-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: 'mic-1' } } })
    expect(latest().start).toHaveBeenCalledWith(track)
    session.stop()
    latest().onend?.()
    expect(track.stop).toHaveBeenCalled()
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('releases a microphone that opens after the press was cancelled', async () => {
    const { session } = begin('mic-1')
    session.cancel()
    await vi.advanceTimersByTimeAsync(0)
    expect(track.stop).toHaveBeenCalled()
    expect(FakeRecognition.instances).toHaveLength(0)
  })
})

describe('browser voice check', () => {
  it('passes once recognition stays open and reports no microphone choice', async () => {
    const result = browserProvider.check()
    await vi.advanceTimersByTimeAsync(0)
    latest().onstart?.()
    await vi.advanceTimersByTimeAsync(1_200)
    await expect(result).resolves.toEqual({ microphoneChoice: false })
    expect(latest().start).toHaveBeenCalledOnce()
    expect(track.stop).toHaveBeenCalled()
  })

  it('detects browsers that accept a chosen microphone', async () => {
    FakeRecognition.choosesTracks = true
    const result = browserProvider.check()
    await vi.advanceTimersByTimeAsync(0)
    latest().onstart?.()
    await vi.advanceTimersByTimeAsync(1_200)
    await expect(result).resolves.toEqual({ microphoneChoice: true })
  })

  it('fails when the service is refused after starting', async () => {
    const result = browserProvider.check()
    const expectation = expect(result).rejects.toMatchObject({ code: 'service' })
    await vi.advanceTimersByTimeAsync(0)
    latest().onstart?.()
    latest().onerror?.({ error: 'service-not-allowed' })
    await expectation
  })

  it('names a denied permission, a missing API, and an insecure page', async () => {
    getUserMedia.mockRejectedValueOnce(
      Object.assign(new Error('denied'), { name: 'NotAllowedError' })
    )
    await expect(browserProvider.check()).rejects.toMatchObject({ code: 'permission' })

    vi.stubGlobal('window', { isSecureContext: true })
    await expect(browserProvider.check()).rejects.toMatchObject({ code: 'unsupported' })
    expect(browserProvider.supported()).toBe(false)

    vi.stubGlobal('window', {
      isSecureContext: false,
      webkitSpeechRecognition: FakeRecognition,
    })
    await expect(browserProvider.check()).rejects.toMatchObject({ code: 'insecure' })
    expect(browserProvider.supported()).toBe(false)
  })
})

describe('speechServiceOwner', () => {
  it('names the company behind the browser', () => {
    expect(speechServiceOwner('Mozilla/5.0 (X11; Linux) Chrome/140 Safari/537')).toBe('Google')
    expect(speechServiceOwner('Mozilla/5.0 (Windows) Chrome/140 Safari/537 Edg/140')).toBe(
      'Microsoft'
    )
    expect(speechServiceOwner('Mozilla/5.0 (iPhone) CriOS/140 Safari/604')).toBe('Apple')
    expect(speechServiceOwner('Mozilla/5.0 (Macintosh) Version/19 Safari/605')).toBe('Apple')
    expect(speechServiceOwner('Mozilla/5.0 (X11) Chrome/140 Safari/537 OPR/120')).toBeUndefined()
  })
})
