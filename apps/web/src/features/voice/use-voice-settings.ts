import { useSyncExternalStore } from 'react'
import { browserProvider } from './browser-provider'
import type { VoiceProvider } from './provider'
import {
  readVoiceSettings,
  saveVoiceSettings,
  subscribeVoiceSettings,
  type VoiceSettings,
} from './voice-settings'

const PROVIDERS: readonly VoiceProvider[] = [browserProvider]

export function useVoiceSettings(): {
  settings: VoiceSettings
  /** The selected provider, whether or not it works on this device. */
  provider: VoiceProvider | undefined
  update: (patch: Partial<VoiceSettings>) => void
} {
  const settings = useSyncExternalStore(
    subscribeVoiceSettings,
    readVoiceSettings,
    readVoiceSettings
  )
  return {
    settings,
    provider: PROVIDERS.find((provider) => provider.id === settings.provider),
    update: saveVoiceSettings,
  }
}
