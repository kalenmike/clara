import { useCallback, useSyncExternalStore } from 'react'
import {
  readColorTheme,
  readColorThemes,
  saveColorTheme,
  subscribeColorTheme,
  subscribeColorThemes,
} from './color-theme'

export function useColorTheme() {
  const theme = useSyncExternalStore(subscribeColorTheme, readColorTheme, readColorTheme)

  const setTheme = useCallback((next: string) => {
    saveColorTheme(next)
  }, [])

  return { theme, setTheme }
}

/** The bundled palette, desktop folder themes, and the active shared theme. */
export function useColorThemes() {
  return useSyncExternalStore(subscribeColorThemes, readColorThemes, readColorThemes)
}
