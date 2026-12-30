import { useCallback, useSyncExternalStore } from 'react'
import {
  readShortcutHints,
  saveShortcutHints,
  subscribeShortcutHints,
} from '@/features/shortcuts/shortcut-hints'

export function useShortcutHints() {
  const enabled = useSyncExternalStore(subscribeShortcutHints, readShortcutHints, readShortcutHints)

  const setEnabled = useCallback((next: boolean) => {
    saveShortcutHints(next)
  }, [])

  return { enabled, setEnabled }
}
