import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UseVoiceOutputResult } from '@/features/voice-output/use-voice-output'
import type { SpeechBackendInfo, SpeechCapabilities } from '@/features/voice-output/provider'
import { VoiceOutputError } from '@/features/voice-output/provider'

const mocks = vi.hoisted(() => ({ hook: vi.fn() }))

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))
vi.mock('@/features/voice-output/use-voice-output', () => ({
  useVoiceOutput: mocks.hook,
}))

import { VoiceOutputCard } from './voice-output-card'

const BACKENDS: SpeechBackendInfo[] = [
  { id: 'blab', name: 'Blab', description: 'Local speech service' },
]
const CAPS: SpeechCapabilities = {
  voices: [
    { id: 'voice-1', name: 'Voice One', language: 'en' },
    { id: 'voice-2', name: 'Voice Two' },
  ],
  defaultVoice: 'voice-1',
  speed: { min: 0.5, max: 2, default: 1 },
  sampleRate: 24_000,
  outputs: ['local'],
}

const BASE: UseVoiceOutputResult = {
  settings: { enabled: false, backend: 'blab', alwaysSpeak: false, selected: {} },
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

function render(overrides: Partial<UseVoiceOutputResult> = {}) {
  mocks.hook.mockReturnValue({ ...BASE, ...overrides })
  return renderToStaticMarkup(<VoiceOutputCard />)
}

beforeEach(() => mocks.hook.mockReset())

describe('VoiceOutputCard on desktop', () => {
  it('shows the backend, switches, and preview without enabling controls on mount', () => {
    const html = render()

    expect(html).toContain('id="setting-voice-output"')
    expect(html).toContain('Voice output')
    expect(html).toContain('Blab')
    expect(html).toContain('Use voice output')
    expect(html).toContain('Always speak response')
    expect(html).toContain('Preview voice')
    expect(html).not.toContain('role="alert"')
    expect(html).not.toContain('aria-label="Speech speed"')
  })

  it('renders the effective voice and speed with a fallback note when saved prefs are stale', () => {
    const html = render({
      settings: {
        enabled: true,
        backend: 'blab',
        alwaysSpeak: true,
        selected: { blab: { voice: 'gone', speed: 9 } },
      },
      capabilities: CAPS,
      resolution: {
        voice: 'voice-1',
        speed: 1.25,
        voiceFallback: true,
        speedAdjusted: true,
        speedClamped: true,
      },
      available: true,
    })

    expect(html).toContain('1.25×')
    expect(html).toContain('aria-label="Speech speed"')
    expect(html).toContain('Your saved voice or speed isn&#x27;t available')
    expect(html).toContain('Using Voice One at 1.25× instead')
  })

  it('shows the backend failure with a retry action and keeps controls available', () => {
    const html = render({
      checkError: new VoiceOutputError(
        'unavailable',
        'Blab is not running. Start Blab and try again.'
      ),
    })

    expect(html).toContain('role="alert"')
    expect(html).toContain('Blab is not running. Start Blab and try again.')
    expect(html).toContain('Retry')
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

  it('shows checking status while a backend check is running', () => {
    const html = render({ checking: true })

    expect(html).toContain('Checking that voice output works')
    expect(html).toContain('Preview voice')
  })
})
