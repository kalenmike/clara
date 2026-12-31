import { useEffect, useRef, useState } from 'react'
import type { ClaraPermissionRequest } from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'
import { isLocationRecoveryError } from '@/features/chat/location-recovery'
import { useReplyPermission } from '@/features/chat/use-permissions'

export type PermissionDecision = 'once' | 'always' | 'reject'

type PermissionSelection = {
  threadID: string
  id: string | null
  index: number
}

/**
 * Pick the visible request. A still-pending selection keeps its identity when
 * another request clears, while a cleared selected request falls back to the
 * same position so the next one in the queue takes its place.
 */
export function resolvePermissionIndex(
  requests: readonly { id: string }[],
  active: { id: string | null; index: number }
): number {
  if (requests.length === 0) return -1
  const selectedIndex = active.id ? requests.findIndex((request) => request.id === active.id) : -1
  return selectedIndex >= 0 ? selectedIndex : Math.min(active.index, requests.length - 1)
}

export function usePermissionQueue(threadID: string, requests: readonly ClaraPermissionRequest[]) {
  const requestIDsKey = requests.map((request) => request.id).join('\u0000')
  const selection = usePermissionSelection(threadID, requests)
  const submissions = usePermissionSubmissions(threadID, selection.request, requestIDsKey)
  return { ...selection, ...submissions }
}

function usePermissionSelection(threadID: string, requests: readonly ClaraPermissionRequest[]) {
  const [selection, setSelection] = useState<PermissionSelection>({
    threadID,
    id: null,
    index: 0,
  })
  const activeSelection =
    selection.threadID === threadID ? selection : { threadID, id: null, index: 0 }
  const index = resolvePermissionIndex(requests, activeSelection)
  const request = index >= 0 ? requests[index] : undefined

  const select = (nextIndex: number) => {
    const next = requests[nextIndex]
    if (!next) return
    setSelection({ threadID, index: nextIndex, id: next.id })
  }

  return {
    request,
    index,
    total: requests.length,
    hasPrevious: index > 0,
    hasNext: index >= 0 && index < requests.length - 1,
    selectPrevious: () => select(index - 1),
    selectNext: () => select(index + 1),
  }
}

function usePermissionSubmissions(
  threadID: string,
  request: ClaraPermissionRequest | undefined,
  requestIDsKey: string
) {
  const reply = useReplyPermission()
  const [pending, setPending] = useState<Readonly<Record<string, PermissionDecision>>>({})
  const inFlight = useRef(new Set<string>())

  // Keep a successful reply busy until the server clears its request. This
  // closes the gap before the permission list refreshes, so a second click
  // cannot race the first answer.
  useEffect(() => {
    const ids = new Set(requestIDsKey ? requestIDsKey.split('\u0000') : [])
    for (const id of inFlight.current) {
      if (!ids.has(id)) inFlight.current.delete(id)
    }
    setPending((current) => {
      const entries = Object.entries(current)
      if (entries.every(([id]) => ids.has(id))) return current
      return Object.fromEntries(entries.filter(([id]) => ids.has(id)))
    })
  }, [requestIDsKey])

  const answer = async (decision: PermissionDecision) => {
    if (!request || inFlight.current.has(request.id)) return
    const requestID = request.id
    inFlight.current.add(requestID)
    setPending((current) => ({ ...current, [requestID]: decision }))
    try {
      await reply.mutateAsync({ threadID, requestID, decision })
    } catch (cause) {
      inFlight.current.delete(requestID)
      setPending((current) => {
        if (!(requestID in current)) return current
        const next = { ...current }
        delete next[requestID]
        return next
      })
      if (!isLocationRecoveryError(cause)) {
        toast.error('Could not answer the permission request. Try again.')
      }
    }
  }

  return {
    pendingDecision: request ? pending[request.id] : undefined,
    answer,
  }
}
