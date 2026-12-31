import { useCallback, useState } from 'react'
import {
  readProjectFilter,
  readThreadFilter,
  saveProjectFilter,
  saveThreadFilter,
} from '@/lib/storage'
import { threadFilterFromProjectFilter, type ThreadFilter } from './thread-filter'

type FilterState = {
  spaceID: string | null
  filter: ThreadFilter | null
}

function loadThreadFilter(spaceID: string | null): ThreadFilter | null {
  if (!spaceID) return null
  const stored = readThreadFilter(spaceID)
  if (stored) return stored
  return threadFilterFromProjectFilter(readProjectFilter(spaceID))
}

/**
 * The thread filter for one space, persisted under the new key. When no new
 * filter exists, the legacy project filter is migrated in memory; editing or
 * clearing the filter writes the new format and removes the legacy key so the
 * old selection cannot come back on a later load.
 *
 * Values are not pruned against current options because Cases load lazily;
 * stored condition values stay so the editor can show and edit them.
 */
export function useThreadFilter(spaceID: string | null) {
  const [state, setState] = useState<FilterState>(() => ({
    spaceID,
    filter: loadThreadFilter(spaceID),
  }))

  const filter = state.spaceID === spaceID ? state.filter : loadThreadFilter(spaceID)
  if (state.spaceID !== spaceID) {
    setState({ spaceID, filter })
  }

  const setFilter = useCallback(
    (next: ThreadFilter | null) => {
      if (spaceID) {
        saveThreadFilter(spaceID, next)
        if (readProjectFilter(spaceID) !== null) saveProjectFilter(spaceID, null)
      }
      setState({ spaceID, filter: next })
    },
    [spaceID]
  )

  return { filter, setFilter }
}
