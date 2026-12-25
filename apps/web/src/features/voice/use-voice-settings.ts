import { useSyncExternalStore } from 'react'
import { isDesktop } from '@/lib/runtime'
import { voiceProvider } from './voice-readiness'
import type { VoiceProvider } from './provider'
import {
  readVoiceSettings,
  saveVoiceSettings,
  subscribeVoiceSettings,
  type VoiceSettings,
} from './voice-settings'

export { voiceProvider } from './voice-readiness'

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
    provider: voiceProvider(settings.provider, isDesktop),
    update: saveVoiceSettings,
  }
}
