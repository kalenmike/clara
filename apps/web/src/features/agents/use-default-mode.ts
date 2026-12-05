import { useCallback, useSyncExternalStore } from 'react'
import {
  readDefaultMode,
  saveDefaultMode,
  subscribeDefaultMode,
  type DefaultModeChoice,
} from './default-mode'

export function useDefaultMode() {
  const getSettings = useCallback(() => readDefaultMode(), [])
  const settings = useSyncExternalStore(subscribeDefaultMode, getSettings, getSettings)
  const update = useCallback((choice: DefaultModeChoice) => saveDefaultMode(choice), [])
  return { settings, update }
}
