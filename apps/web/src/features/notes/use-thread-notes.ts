import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ClaraThreadNotes } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import {
  ThreadNotesController,
  initialThreadNotesSnapshot,
  type ThreadNotesSnapshot,
} from './thread-notes-controller'

export type { ThreadNotesSaveStatus } from './thread-notes-controller'

export function useThreadNotes(threadID: string | undefined) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: queryKeys.threadNotes(threadID ?? 'none'),
    queryFn: () => client!.thread.notes.get({ threadID: threadID! }),
    enabled: Boolean(client && threadID),
  })

  const clientRef = useRef(client)
  const queryClientRef = useRef(queryClient)
  clientRef.current = client
  queryClientRef.current = queryClient

  const cachedFor = useCallback(
    (id: string) =>
      queryClientRef.current.getQueryData<ClaraThreadNotes>(queryKeys.threadNotes(id)),
    []
  )
  const [snapshot, setSnapshot] = useState<ThreadNotesSnapshot>(() =>
    initialThreadNotesSnapshot(threadID, threadID ? cachedFor(threadID) : undefined)
  )
  const controllerRef = useRef<ThreadNotesController | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = new ThreadNotesController({
      threadID,
      getClient: () => clientRef.current?.thread.notes,
      getCached: cachedFor,
      cacheNote: (id, note) => {
        queryClientRef.current.setQueryData(queryKeys.threadNotes(id), note)
      },
      onChange: setSnapshot,
    })
  }
  const controller = controllerRef.current

  useEffect(() => {
    controller.setThread(threadID)
  }, [controller, threadID])

  useEffect(() => {
    if (query.data) controller.receive(query.data)
  }, [controller, query.data])

  useEffect(() => () => void controller.dispose(), [controller])

  useEffect(() => {
    const flushHidden = () => {
      if (document.visibilityState === 'hidden') void controller.flush()
    }
    const pageHide = () => {
      void controller.flush()
    }
    document.addEventListener('visibilitychange', flushHidden)
    window.addEventListener('pagehide', pageHide)
    return () => {
      document.removeEventListener('visibilitychange', flushHidden)
      window.removeEventListener('pagehide', pageHide)
    }
  }, [controller])

  const change = useCallback((body: string) => controller.change(body), [controller])
  const flush = useCallback(() => void controller.flush(), [controller])
  const retry = useCallback(() => void controller.retry(), [controller])
  const reloadLatest = useCallback(() => controller.reloadLatest(), [controller])
  const keepMine = useCallback(() => void controller.keepMine(), [controller])

  return {
    ...snapshot,
    query,
    change,
    flush,
    retry,
    reloadLatest,
    keepMine,
  }
}
