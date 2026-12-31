import { useEffect, useRef } from 'react'
import { useClaraConnection } from '@clara/sdk-react'
import { migrateLegacyOwnDrafts } from '@/features/threads/local-drafts'

/**
 * Convert this browser's old server-backed empty drafts into local drafts once
 * per page load, so they stop appearing as hub threads with no transcript.
 */
export function useLegacyDraftMigration(): void {
  const { client, status } = useClaraConnection()
  const attempted = useRef(false)

  useEffect(() => {
    if (status !== 'connected' || !client || attempted.current) return
    attempted.current = true
    void migrateLegacyOwnDrafts(client)
  }, [client, status])
}
