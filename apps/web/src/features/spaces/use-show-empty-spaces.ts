import { useCallback, useSyncExternalStore } from 'react'
import {
  readShowEmptySpaces,
  saveShowEmptySpaces,
  subscribeShowEmptySpaces,
} from '@/features/spaces/show-empty-spaces'

export function useShowEmptySpaces() {
  const showEmpty = useSyncExternalStore(
    subscribeShowEmptySpaces,
    readShowEmptySpaces,
    readShowEmptySpaces
  )

  const setShowEmpty = useCallback((next: boolean) => {
    saveShowEmptySpaces(next)
  }, [])

  return { showEmpty, setShowEmpty }
}
