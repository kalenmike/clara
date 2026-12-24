import type { ClaraThread } from '@clara/api-contract'

const MOVE_THREAD_EVENT = 'clara:move-thread'

/** Open the Move location dialog for a thread, whatever is on screen. */
export function requestMoveThread(thread: ClaraThread): void {
  window.dispatchEvent(new CustomEvent<ClaraThread>(MOVE_THREAD_EVENT, { detail: thread }))
}

/** Listen for move requests; returns the cleanup. */
export function onMoveThreadRequest(listener: (thread: ClaraThread) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<ClaraThread>).detail)
  window.addEventListener(MOVE_THREAD_EVENT, handle)
  return () => window.removeEventListener(MOVE_THREAD_EVENT, handle)
}
