import { useCallback, useSyncExternalStore } from 'react'
import {
  readVoiceOutputSettings,
  saveVoiceOutputSettings,
  subscribeVoiceOutputSettings,
  type VoiceOutputSettings,
} from './voice-output-settings'

export function useVoiceOutputSettings(): {
  settings: VoiceOutputSettings
  update: (patch: Partial<VoiceOutputSettings>) => void
} {
  const settings = useSyncExternalStore(
    subscribeVoiceOutputSettings,
    readVoiceOutputSettings,
    readVoiceOutputSettings
  )
  const update = useCallback((patch: Partial<VoiceOutputSettings>) => {
    saveVoiceOutputSettings(patch)
  }, [])
  return { settings, update }
}
