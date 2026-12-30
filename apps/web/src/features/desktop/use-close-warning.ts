import { useCallback, useEffect, useSyncExternalStore } from 'react'
import {
  readCloseWarningPreference,
  saveCloseWarningPreference,
  subscribeCloseWarningPreference,
  type CloseBehavior,
} from './close-warning-settings'
import { setCloseGuard } from './desktop-close-bridge'

/** Device-local close-warning preference, kept in sync with the desktop shell. */
export function useCloseWarning() {
  const behavior = useSyncExternalStore(
    subscribeCloseWarningPreference,
    readCloseWarningPreference,
    readCloseWarningPreference
  )

  useEffect(() => {
    void setCloseGuard(behavior !== 'leave').catch(() => {})
  }, [behavior])

  const setBehavior = useCallback((next: CloseBehavior) => {
    saveCloseWarningPreference(next)
  }, [])

  return { behavior, setBehavior }
}
