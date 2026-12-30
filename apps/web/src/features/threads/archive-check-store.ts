import { useSyncExternalStore } from 'react'
import type { ClaraThread } from '@clara/api-contract'

/** One archive held back until the person decides what to do with open work. */
export type ArchiveCheckRequest = {
  thread: ClaraThread
  findings: readonly string[]
  /** Archive the thread as asked, despite the findings. */
  proceed: () => void
}

/**
 * The archive waiting for confirmation, held in memory only. Any row or panel
 * can raise one, and the single dialog in the app shell answers it.
 */
let request: ArchiveCheckRequest | null = null
const listeners = new Set<() => void>()

function publish(next: ArchiveCheckRequest | null): void {
  request = next
  for (const listener of listeners) listener()
}

export function requestArchiveCheck(next: ArchiveCheckRequest): void {
  publish(next)
}

export function clearArchiveCheck(): void {
  if (request) publish(null)
}

function read(): ArchiveCheckRequest | null {
  return request
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useArchiveCheckRequest(): ArchiveCheckRequest | null {
  return useSyncExternalStore(subscribe, read, read)
}
