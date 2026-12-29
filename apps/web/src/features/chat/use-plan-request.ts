import { useEffect, useMemo, useRef, useState } from 'react'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'
import { isLocationRecoveryError } from '@/features/chat/location-recovery'
import {
  findLatestPlanRequest,
  planRequestProgress,
  type PlanRequest,
} from '@/features/chat/plan-request'
import { claraEventMetadata } from '@/features/chat/system-events'
import { useSendSynthetic } from '@/features/chat/use-chat'

/** Idle requests may set up a plan without starting work. */
const PLAN_REQUEST =
  'Create a short todo list for this task with your todo list tool. Do not implement or explain.'
/** A running agent keeps going after refreshing its checklist. */
const PLAN_REQUEST_BUSY =
  'Create a todo list for the current task with your todo list tool, then continue the current work. Do not stop.'
const UPDATE_REQUEST = 'Refresh the todo list with the current plan and progress. Do not explain.'
const UPDATE_REQUEST_BUSY =
  'Refresh the todo list with current progress, then continue the current work. Do not stop.'

/**
 * Ask the agent to write or refresh its todo list, and track the request until
 * it answers or stops. Key the caller by thread, since the state is per thread.
 */
export function usePlanRequest({
  threadID,
  messages,
  hasPlan,
  busy,
}: {
  threadID: string
  messages: ClaraThreadMessage[]
  hasPlan: boolean
  busy: boolean
}): { pending: boolean; request: () => Promise<void> } {
  const [submitting, setSubmitting] = useState<'plan' | 'update' | null>(null)
  const [requested, setRequested] = useState<PlanRequest | null>(null)
  const [sawBusy, setSawBusy] = useState(false)
  const inFlight = useRef(false)
  const sendSynthetic = useSendSynthetic(threadID)

  const latest = useMemo(() => findLatestPlanRequest(messages), [messages])
  const activeRequest = latest && (!requested || latest.time >= requested.time) ? latest : requested
  const progress = activeRequest ? planRequestProgress(messages, activeRequest) : 'responded'
  const inTranscript = Boolean(activeRequest && latest?.id === activeRequest.id)
  const stopped = !busy && (inTranscript || sawBusy)
  const awaiting = progress === 'waiting' && !stopped
  const pending = sendSynthetic.isPending || submitting !== null || awaiting

  useEffect(() => {
    if (busy) setSawBusy(true)
  }, [busy])

  const request = async () => {
    if (!threadID || pending || inFlight.current) return
    inFlight.current = true
    const kind = hasPlan ? 'update' : 'plan'
    setSubmitting(kind)
    setSawBusy(busy)
    try {
      const result = await sendSynthetic.mutateAsync({
        text:
          kind === 'update'
            ? busy
              ? UPDATE_REQUEST_BUSY
              : UPDATE_REQUEST
            : busy
              ? PLAN_REQUEST_BUSY
              : PLAN_REQUEST,
        description: kind === 'update' ? 'Requested a plan update' : 'Requested a plan',
        metadata: claraEventMetadata(kind === 'update' ? 'plan-update' : 'plan-request'),
        delivery: 'steer',
        resume: true,
      })
      setRequested({ id: result.id, time: result.time.created })
    } catch (cause) {
      if (isLocationRecoveryError(cause)) return
      toast.error(
        kind === 'update'
          ? 'Could not request an update. Try again.'
          : 'Could not request a plan. Try again.'
      )
    } finally {
      inFlight.current = false
      setSubmitting(null)
    }
  }

  return { pending, request }
}
