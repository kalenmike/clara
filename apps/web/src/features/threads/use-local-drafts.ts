import { useMemo, useSyncExternalStore } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { draftChangeRevision, subscribeDraftChanges } from '@/lib/draft-events'
import { localDraftThreads, readLocalDraft, type LocalDraft } from '@/features/threads/local-drafts'

export function useLocalDraft(threadID: string | undefined): LocalDraft | undefined {
  const revision = useSyncExternalStore(subscribeDraftChanges, draftChangeRevision, () => 0)
  return useMemo(
    () => (threadID ? readLocalDraft(threadID) : undefined),
    // The revision changes whenever draft storage or text changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [threadID, revision]
  )
}

export function useLocalDraftThreads(
  spaceID: string | null | undefined,
  search = ''
): ClaraThread[] {
  const revision = useSyncExternalStore(subscribeDraftChanges, draftChangeRevision, () => 0)
  return useMemo(
    () => localDraftThreads(spaceID, search),
    // The revision changes whenever draft storage or text changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spaceID, search, revision]
  )
}
