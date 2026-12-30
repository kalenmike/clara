import { useCallback, useSyncExternalStore } from 'react'
import { readUiSize, saveUiSize, subscribeUiSize, type UiSize } from '@clara/ui/lib/ui-size'

export function useUiSize() {
  const size = useSyncExternalStore(subscribeUiSize, readUiSize, readUiSize)

  const setSize = useCallback((next: UiSize) => {
    saveUiSize(next)
  }, [])

  return { size, setSize }
}
