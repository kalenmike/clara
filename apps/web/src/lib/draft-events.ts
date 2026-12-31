/**
 * Local draft state lives in localStorage, outside React. Composer text saves
 * and draft metadata writes bump one revision so the sidebar and draft views
 * rerender without polling or reloading.
 */
let revision = 0
const listeners = new Set<() => void>()

export function draftChangeRevision(): number {
  return revision
}

export function notifyDraftChanges(): void {
  revision += 1
  for (const listener of listeners) listener()
}

export function subscribeDraftChanges(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (!event.key) {
      notifyDraftChanges()
      return
    }
    if (event.key === 'clara.localDrafts.v1' || event.key.startsWith('clara.draft.')) {
      notifyDraftChanges()
    }
  }
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}
