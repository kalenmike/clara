const THREAD_LIST_FOCUS_EVENT = 'clara:focus-thread-list'

let pending = false

/**
 * The order to try when focusing the sidebar list: the open thread first, then
 * the rows currently rendered, then the rest of the list, and finally search.
 */
export function threadListFocusOrder(
  currentThreadID: string | undefined,
  renderedIDs: readonly string[],
  allIDs: readonly string[]
): string[] {
  const ordered: string[] = []
  const seen = new Set<string>()

  for (const id of [currentThreadID, ...renderedIDs, ...allIDs]) {
    if (!id || seen.has(id)) continue
    seen.add(id)
    ordered.push(id)
  }

  return ordered
}

/** Ask the visible thread list to take focus, reopening the drawer when narrow. */
export function requestThreadListFocus(): void {
  pending = true
  window.dispatchEvent(new Event(THREAD_LIST_FOCUS_EVENT))
}

export function hasPendingThreadListFocus(): boolean {
  return pending
}

export function takeThreadListFocusRequest(): boolean {
  if (!pending) return false
  pending = false
  return true
}

export function subscribeThreadListFocus(listener: () => void): () => void {
  const handle = () => listener()
  window.addEventListener(THREAD_LIST_FOCUS_EVENT, handle)
  return () => {
    window.removeEventListener(THREAD_LIST_FOCUS_EVENT, handle)
  }
}
