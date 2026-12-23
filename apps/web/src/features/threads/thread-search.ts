import type { ClaraThread } from '@clara/api-contract'
import { mergeThreadPages } from '@/features/threads/thread-sections'

/** Keep the threads whose title contains the search text; blank text keeps all. */
export function filterThreadsByTitle(
  threads: readonly ClaraThread[],
  search: string
): readonly ClaraThread[] {
  const text = search.trim().toLowerCase()
  if (!text) return threads
  return threads.filter((thread) => thread.title?.toLowerCase().includes(text))
}

/**
 * Rows for a search: title matches from the loaded list right away, plus what
 * the server found. A harness may match on more than the title, so its answer
 * to the current text is kept whole. Rows left from earlier text are held to
 * the title match until that answer arrives.
 */
export function searchThreadRows({
  loaded,
  server,
  search,
  serverSettled,
}: {
  loaded: readonly ClaraThread[]
  server: readonly ClaraThread[]
  search: string
  serverSettled: boolean
}): ClaraThread[] {
  return mergeThreadPages([
    filterThreadsByTitle(loaded, search),
    serverSettled ? server : filterThreadsByTitle(server, search),
  ])
}
