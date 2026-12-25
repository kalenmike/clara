import { useCallback, useEffect, useRef } from 'react'
import {
  baselineAutoSpeak,
  createAutoSpeakState,
  markAutoSpeakSeen,
  syncAutoSpeak,
  type AutoSpeakState,
} from './auto-speak'
import type { ClaraThreadMessage } from '@clara/api-contract'

export type UseAutoSpeakInput = {
  threadID: string | null
  messages: readonly ClaraThreadMessage[]
  /** Changes when history is hydrated, refetched, or an older page is merged. */
  baselineKey?: string | number
  enabled: boolean
  available: boolean
  alwaysSpeak: boolean
  activeMessageID?: string
  onSpeak: (text: string, messageID: string) => void
  stop: () => void
}

/**
 * Speak newly finalized assistant replies in the active thread. History loads,
 * refetches, thread switches, and background threads never trigger speech.
 */
export function useAutoSpeak(input: UseAutoSpeakInput): {
  markSeen: (messageID: string) => void
} {
  const stateRef = useRef<AutoSpeakState>(createAutoSpeakState())
  const threadRef = useRef<string | null>(input.threadID)
  threadRef.current = input.threadID
  const messagesRef = useRef(input.messages)
  messagesRef.current = input.messages
  const activeMessageRef = useRef(input.activeMessageID)
  activeMessageRef.current = input.activeMessageID
  const onSpeakRef = useRef(input.onSpeak)
  onSpeakRef.current = input.onSpeak
  const stopRef = useRef(input.stop)
  stopRef.current = input.stop
  const speak = input.enabled && input.available && input.alwaysSpeak

  // Hydrated, refetched, or older history is baseline only, never spoken.
  useEffect(() => {
    const threadID = input.threadID
    if (!threadID) return
    stateRef.current = baselineAutoSpeak(stateRef.current, threadID, messagesRef.current)
  }, [input.baselineKey, input.threadID])

  const previousThreadRef = useRef(input.threadID)
  useEffect(() => {
    if (previousThreadRef.current === input.threadID) return
    previousThreadRef.current = input.threadID
    stopRef.current()
  }, [input.threadID])

  useEffect(() => {
    if (!input.enabled) stopRef.current()
  }, [input.enabled])

  useEffect(
    () => () => {
      stopRef.current()
    },
    []
  )

  useEffect(() => {
    const result = syncAutoSpeak(stateRef.current, {
      threadID: input.threadID,
      messages: input.messages,
      speak,
      activeMessageID: activeMessageRef.current,
    })
    stateRef.current = result.state
    if (result.stop) stopRef.current()
    if (result.message && speak) {
      onSpeakRef.current(result.message.text, result.message.messageID)
    }
  }, [input.messages, input.threadID, speak])

  const markSeen = useCallback((messageID: string) => {
    const threadID = threadRef.current
    if (!threadID || !messageID) return
    stateRef.current = markAutoSpeakSeen(stateRef.current, threadID, messageID)
  }, [])

  return { markSeen }
}
