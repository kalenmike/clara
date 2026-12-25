import { useCallback, useEffect, useRef } from 'react'
import { chatStore } from '@clara/sdk'
import { useClaraEvents } from '@clara/sdk-react'
import {
  autoSpeakEventMessage,
  autoSpeakEventResult,
  autoSpeakSettleResult,
  baselineAutoSpeak,
  createAutoSpeakState,
  isAutoSpeakSettleEvent,
  markAutoSpeakSeen,
  syncAutoSpeak,
  type AutoSpeakState,
} from './auto-speak'
import type { ClaraThreadMessage } from '@clara/api-contract'

export type UseAutoSpeakInput = {
  threadID: string | null
  messages: readonly ClaraThreadMessage[]
  /** Changes when a thread's history loads, reloads, or an older page merges. */
  baselineKey?: string | number
  enabled: boolean
  available: boolean
  alwaysSpeak: boolean
  /** The active thread has a run in progress; falling to false settles a turn. */
  busy?: boolean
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
  const speakRef = useRef(speak)
  speakRef.current = speak
  const previousBusyRef = useRef(input.busy ?? false)
  const { subscribe } = useClaraEvents()

  const speakSettled = useCallback((threadID: string, messages: readonly ClaraThreadMessage[]) => {
    const result = autoSpeakSettleResult(stateRef.current, threadID, messages)
    stateRef.current = result.state
    if (result.message) {
      onSpeakRef.current(result.message.text, result.message.messageID)
    }
  }, [])

  // Speak from live completion events rather than waiting for a render, so a
  // background window and a concurrent history refresh cannot drop the reply.
  // A terminal turn event settles the newest reply even when the harness did
  // not send a message-specific step-ended event.
  useEffect(
    () =>
      subscribe((event) => {
        const threadID = threadRef.current
        if (!threadID) return
        const messageID = autoSpeakEventMessage(event, threadID)
        const settle = !messageID && isAutoSpeakSettleEvent(event, threadID)
        if (!messageID && !settle) return
        queueMicrotask(() => {
          if (!speakRef.current || threadRef.current !== threadID) return
          const messages = chatStore.getSnapshot(threadID).messages
          if (messageID) {
            const result = autoSpeakEventResult(stateRef.current, event, threadID, messages)
            stateRef.current = result.state
            if (result.message) {
              onSpeakRef.current(result.message.text, result.message.messageID)
            }
            return
          }
          speakSettled(threadID, messages)
        })
      }),
    [speakSettled, subscribe]
  )

  // Hydrated, reloaded, or older history is baseline only, never spoken.
  useEffect(() => {
    const threadID = input.threadID
    if (!threadID) return
    stateRef.current = baselineAutoSpeak(stateRef.current, threadID, messagesRef.current)
  }, [input.baselineKey, input.threadID])

  // Rendered fallback when the active thread's run state goes from busy to
  // idle without a live event reaching the hook.
  useEffect(() => {
    const wasBusy = previousBusyRef.current
    previousBusyRef.current = input.busy ?? false
    if (!wasBusy || input.busy) return
    const threadID = input.threadID
    if (!threadID || !speakRef.current) return
    speakSettled(threadID, messagesRef.current)
  }, [input.busy, input.threadID, speakSettled])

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
