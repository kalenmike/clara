import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { VoiceProvider } from '@/features/voice/provider'
import type { WakeCapabilities } from '@/features/wake/provider'
import { WakeError } from '@/features/wake/provider'
import type { UseWakeResult } from '@/features/wake/use-wake'

const mocks = vi.hoisted(() => ({ wake: vi.fn(), voice: vi.fn() }))

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))
vi.mock('@/features/wake/use-wake', () => ({ useWake: mocks.wake }))
vi.mock('@/features/voice/use-voice-settings', () => ({ useVoiceSettings: mocks.voice }))

import { WakeWordCard } from './wake-word-card'

const CAPABILITIES: WakeCapabilities = {
  backend: 'blab',
  reachable: true,
  available: true,
  requiredModel: true,
  voiceInputReady: true,
  models: [
    { id: 'hey_clara', name: 'Hey Clara' },
    { id: 'hey_jarvis', name: 'Hey Jarvis' },
  ],
  default: 'hey_clara',
  threshold: { min: 0.3, max: 0.9, default: 0.6 },
}

const ACTIONS = {
  refresh: async () => {},
  enable: async () => {},
  disable: () => {},
  retry: async () => {},
  changeBackend: async () => {},
  changeModel: async () => {},
  changeThreshold: async () => {},
  changeAutoSend: () => {},
}

const BASE: UseWakeResult = {
  settings: { enabled: false, backend: 'blab', model: '', threshold: null, autoSend: false },
  phase: 'off',
  checking: false,
  capabilities: CAPABILITIES,
  ...ACTIONS,
}

function provider(supported: boolean): VoiceProvider {
  return {
    id: 'hex',
    supported: () => supported,
    check: async () => ({ microphoneChoice: true }),
    microphones: async () => ({ items: [] }),
    start: () => ({ stop: () => {}, cancel: () => '' }),
  }
}

function voiceSettings(enabled: boolean, voiceProvider?: VoiceProvider) {
  return {
    settings: {
      enabled,
      provider: 'hex',
      microphone: null,
      microphoneChoice: false,
    },
    provider: voiceProvider,
    update: () => {},
  }
}

function render(
  overrides: Partial<UseWakeResult> = {},
  voice = voiceSettings(true, provider(true))
) {
  mocks.wake.mockReturnValue({ ...BASE, ...overrides })
  mocks.voice.mockReturnValue(voice)
  return renderToStaticMarkup(<WakeWordCard />)
}

function switchTag(html: string): string {
  return /<button[^>]*aria-label="Use wake word"[^>]*>/.exec(html)?.[0] ?? ''
}

function autoSendSwitchTag(html: string): string {
  return (
    /<button[^>]*aria-label="Send automatically after wake dictation"[^>]*>/.exec(html)?.[0] ?? ''
  )
}

function switchDisabled(html: string): boolean {
  return /\sdisabled=""/.test(switchTag(html))
}

beforeEach(() => {
  mocks.wake.mockReset()
  mocks.voice.mockReset()
})

describe('WakeWordCard on desktop', () => {
  it('shows the service, wake model, threshold, and local-only microphone note', () => {
    const html = render()

    expect(html).toContain('id="setting-wake-word"')
    expect(html).toContain('Wake service')
    expect(html).toContain('Blab')
    expect(html).toContain('Wake model')
    expect(html).toContain('Wake threshold')
    expect(html).toContain('0.60')
    expect(html).toContain('Audio stays on this computer')
    expect(html).toContain('hub and relay never receive it')
    expect(html).toContain('This setting stays on this device')
    expect(html).not.toContain('role="alert"')
    expect(switchDisabled(html)).toBe(false)
  })

  it('offers automatic sending only for wake-started fresh drafts', () => {
    const off = render()
    expect(off).toContain('Send automatically after wake dictation')
    expect(off).toContain('Only a fresh draft with no attachments is sent')
    expect(off).toContain('manual voice input stays in the draft unless held to send')
    expect(autoSendSwitchTag(off)).toContain('aria-checked="false"')
    expect(/\sdisabled=""/.test(autoSendSwitchTag(off))).toBe(true)

    const on = render({
      settings: {
        enabled: true,
        backend: 'blab',
        model: 'hey_clara',
        threshold: 0.6,
        autoSend: true,
      },
    })
    expect(autoSendSwitchTag(on)).toContain('aria-checked="true"')
    expect(/\sdisabled=""/.test(autoSendSwitchTag(on))).toBe(false)
  })

  it('explains that voice input must be enabled first and keeps the switch off', () => {
    const html = render({}, voiceSettings(false))

    expect(html).toContain('Voice input must be enabled first')
    expect(html).toContain('let its check pass')
    expect(switchDisabled(html)).toBe(true)
    expect(html).toContain('aria-checked="false"')
  })

  it('shows wake unavailability with a retry action', () => {
    const html = render({ capabilities: { ...CAPABILITIES, available: false } })

    expect(html).toContain('role="alert"')
    expect(html).toContain('Wake word is not available in Blab.')
    expect(html).toContain('Retry')
    expect(switchDisabled(html)).toBe(true)
  })

  it('shows the current listener error with a retry action while keeping the switch on', () => {
    const error = new WakeError('unknown', 'Blab stopped listening.')
    const html = render({
      settings: {
        enabled: true,
        backend: 'blab',
        model: 'hey_clara',
        threshold: 0.6,
        autoSend: false,
      },
      phase: 'error',
      error,
    })

    expect(html).toContain('role="alert"')
    expect(html).toContain('Blab stopped listening.')
    expect(html).toContain('Retry')
    expect(html).toContain('aria-checked="true"')
    expect(switchDisabled(html)).toBe(false)
  })

  it('shows the effective model fallback, saved threshold, and paused status', () => {
    const html = render({
      settings: {
        enabled: true,
        backend: 'blab',
        model: 'gone',
        threshold: 0.75,
        autoSend: false,
      },
      phase: 'paused',
    })

    expect(html).toContain('Using hey_clara instead')
    expect(html).toContain('0.75')
    expect(html).toContain('Wake word paused while voice input is active.')
  })

  it('shows that wake is monitoring speech while wake dictation is active', () => {
    const html = render({
      settings: {
        enabled: true,
        backend: 'blab',
        model: 'hey_clara',
        threshold: 0.6,
        autoSend: false,
      },
      phase: 'monitoring',
    })

    expect(html).toContain('Monitoring for speech to finish voice input.')
    expect(html).not.toContain('Wake word paused while voice input is active.')
  })

  it('shows checking status while a check or start is running', () => {
    const html = render({ checking: true, capabilities: undefined })

    expect(html).toContain('Checking that wake word works')
    expect(html).toContain('Checking wake word support on this device')
    expect(switchDisabled(html)).toBe(true)
  })
})
