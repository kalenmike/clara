import { useCallback, useSyncExternalStore } from 'react'
import {
  readShowArchivedSpaces,
  saveShowArchivedSpaces,
  subscribeShowArchivedSpaces,
} from '@/features/spaces/show-archived-spaces'

export function useShowArchivedSpaces() {
  const showArchived = useSyncExternalStore(
    subscribeShowArchivedSpaces,
    readShowArchivedSpaces,
    readShowArchivedSpaces
  )

  const setShowArchived = useCallback((next: boolean) => {
    saveShowArchivedSpaces(next)
  }, [])

  return { showArchived, setShowArchived }
}
