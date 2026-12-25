import { useCallback, useSyncExternalStore } from 'react'
import {
  readWakeSettings,
  saveWakeSettings,
  subscribeWakeSettings,
  type WakeSettings,
} from './wake-settings'

export function useWakeSettings(): {
  settings: WakeSettings
  update: (patch: Partial<WakeSettings>) => void
} {
  const settings = useSyncExternalStore(subscribeWakeSettings, readWakeSettings, readWakeSettings)
  const update = useCallback((patch: Partial<WakeSettings>) => {
    saveWakeSettings(patch)
  }, [])
  return { settings, update }
}
