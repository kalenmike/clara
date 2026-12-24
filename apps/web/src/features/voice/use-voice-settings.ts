import { useSyncExternalStore } from 'react'
import { isDesktop } from '@/lib/runtime'
import { browserProvider } from './browser-provider'
import { desktopProvider } from './desktop-provider'
import type { VoiceProvider } from './provider'
import {
  readVoiceSettings,
  saveVoiceSettings,
  subscribeVoiceSettings,
  type VoiceSettings,
} from './voice-settings'

export function voiceProvider(id: string): VoiceProvider | undefined {
  if (id === browserProvider.id) return isDesktop ? undefined : browserProvider
  return isDesktop ? desktopProvider(id) : undefined
}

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
    provider: voiceProvider(settings.provider),
    update: saveVoiceSettings,
  }
}
