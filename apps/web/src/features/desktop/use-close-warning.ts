import { useCallback, useEffect, useSyncExternalStore } from 'react'
import {
  readCloseWarningPreference,
  saveCloseWarningPreference,
  subscribeCloseWarningPreference,
} from './close-warning-settings'
import { setCloseGuard } from './desktop-close-bridge'

/** Device-local close-warning preference, kept in sync with the desktop shell. */
export function useCloseWarning() {
  const enabled = useSyncExternalStore(
    subscribeCloseWarningPreference,
    readCloseWarningPreference,
    readCloseWarningPreference
  )

  useEffect(() => {
    void setCloseGuard(enabled).catch(() => {})
  }, [enabled])

  const setEnabled = useCallback((next: boolean) => {
    saveCloseWarningPreference(next)
  }, [])

  return { enabled, setEnabled }
}
