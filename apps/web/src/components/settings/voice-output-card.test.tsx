import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UseVoiceOutputResult } from '@/features/voice-output/use-voice-output'
import type { SpeechBackendInfo, SpeechCapabilities } from '@/features/voice-output/provider'
import { VoiceOutputError } from '@/features/voice-output/provider'

const mocks = vi.hoisted(() => ({ hook: vi.fn() }))

vi.mock('@/features/voice-output/use-voice-output', () => ({
  useVoiceOutput: mocks.hook,
}))

import { VoiceOutputCard } from './voice-output-card'

const BACKENDS: SpeechBackendInfo[] = [
  { id: 'blab', name: 'Blab', description: 'Blab speaks on the hub computer.', version: '1.2' },
]
const CAPS: SpeechCapabilities = {
  backend: BACKENDS[0]!,
  voices: [
    { id: 'voice-1', name: 'Voice One', language: 'en' },
    { id: 'voice-2', name: 'Voice Two' },
  ],
  defaultVoice: 'voice-1',
  speed: { min: 0.5, max: 2, default: 1 },
  sampleRate: 24_000,
  outputs: ['device', 'stream'],
}

const BASE: UseVoiceOutputResult = {
  settings: {
    enabled: false,
    backend: 'blab',
    alwaysSpeak: false,
    output: 'stream',
    selected: {},
  },
  updateSettings: () => {},
  backends: BACKENDS,
  backendsLoaded: true,
  backendsLoading: false,
  checking: false,
  available: false,
  previewActive: false,
  speak: () => {},
  stop: () => {},
  stopAll: () => {},
  check: async () => CAPS,
  ensureChecked: async () => CAPS,
  loadBackends: async () => BACKENDS,
}

const RESOLUTION: NonNullable<UseVoiceOutputResult['resolution']> = {
  voice: 'voice-1',
  speed: 1.25,
  voiceFallback: false,
  speedAdjusted: false,
  speedClamped: false,
}

function render(overrides: Partial<UseVoiceOutputResult> = {}) {
  mocks.hook.mockReturnValue({ ...BASE, ...overrides })
  return renderToStaticMarkup(<VoiceOutputCard />)
}

beforeEach(() => mocks.hook.mockReset())

describe('VoiceOutputCard', () => {
  it('shows hub service info, switches, and preview on every client', () => {
    const html = render()

    expect(html).toContain('id="setting-voice-output"')
    expect(html).toContain('Voice output')
    expect(html).toContain(
      'Read assistant replies aloud with the speech service on your Clara hub.'
    )
    expect(html).toContain('Blab')
    expect(html).toContain('Blab 1.2')
    expect(html).toContain('Blab speaks on the hub computer.')
    expect(html).toContain('Use voice output')
    expect(html).toContain('Always speak response')
    expect(html).toContain('Preview voice')
    expect(html).toContain('Voice output uses the speech service configured on your Clara hub.')
    expect(html).toContain('stored only in this browser or app')
    expect(html).not.toContain('not available on this device')
    expect(html).not.toContain('Audio never goes to your Clara hub')
    expect(html).not.toContain('voice-output-backend')
    expect(html).not.toContain('role="alert"')
    expect(html).not.toContain('aria-label="Speech speed"')
  })

  it('renders the effective playback, voice, and speed controls', () => {
    const html = render({
      capabilities: CAPS,
      resolution: RESOLUTION,
      playback: { output: 'stream', outputFallback: false },
      available: true,
      settings: { ...BASE.settings, enabled: true },
    })

    expect(html).toContain('voice-output-playback')
    expect(html).toContain('Playback')
    expect(html).toContain('Streams speech audio from the hub to this browser or app.')
    expect(html).toContain('1.25×')
    expect(html).toContain('aria-label="Speech speed"')
  })

  it('explains hub-computer playback and falls back with a note when saved output is stale', () => {
    const html = render({
      capabilities: { ...CAPS, outputs: ['device'] },
      resolution: RESOLUTION,
      playback: { output: 'device', outputFallback: true },
      settings: { ...BASE.settings, output: 'stream' },
    })

    expect(html).toContain(
      'Plays on the computer running the speech service; no audio is streamed.'
    )
    expect(html).toContain(
      'Choose this when Clara and the speech service run on the same computer.'
    )
    expect(html).toContain('Your saved playback option isn&#x27;t offered by the hub.')
    expect(html).toContain('Using Speech service device instead.')
  })

  it('renders the effective voice and speed with a fallback note when saved prefs are stale', () => {
    const html = render({
      capabilities: CAPS,
      resolution: {
        ...RESOLUTION,
        voiceFallback: true,
        speedAdjusted: true,
        speedClamped: true,
      },
      playback: { output: 'stream', outputFallback: false },
    })

    expect(html).toContain('Your saved voice or speed isn&#x27;t available')
    expect(html).toContain('Using Voice One at 1.25× instead')
  })

  it('shows service failures, playback failures, and retry', () => {
    const serviceError = render({
      checkError: new VoiceOutputError(
        'unavailable',
        'Blab is not running on the hub computer. Start it and try again.'
      ),
    })
    expect(serviceError).toContain('role="alert"')
    expect(serviceError).toContain('Blab is not running on the hub computer.')
    expect(serviceError).toContain('Retry')

    const playbackError = render({
      capabilities: CAPS,
      resolution: RESOLUTION,
      playback: { output: 'stream', outputFallback: false },
      playbackError: new VoiceOutputError(
        'unsupported',
        'This browser cannot play streamed speech audio.'
      ),
    })
    expect(playbackError).toContain('role="alert"')
    expect(playbackError).toContain('This browser cannot play streamed speech audio.')
  })

  it('turns the preview action into Stop while the preview is active', () => {
    const html = render({
      previewActive: true,
      active: {
        utteranceId: 'speech-1',
        kind: 'preview',
        status: 'speaking',
      },
    })

    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('>Stop</button>')
  })

  it('shows checking status while the hub check is running', () => {
    const html = render({ checking: true })

    expect(html).toContain('Checking the hub’s speech service')
    expect(html).toContain('Preview voice')
  })
})
