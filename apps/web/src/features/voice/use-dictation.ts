import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IDLE_PRESS, pressGesture, type PressEvent, type PressState } from './press-gesture'
import type { VoiceError, VoiceSession } from './provider'
import { useVoiceSettings } from './use-voice-settings'

export type DictationPhase = 'idle' | 'starting' | 'listening' | 'finishing'

export type DictationInput =
  { type: 'press' } | { type: 'release' } | { type: 'interrupt' } | { type: 'toggle' }

type DictationHandlers = {
  onText: (text: string) => void
  onError: (error: VoiceError) => void
  /** The composer is closing mid-sentence; keep the words heard so far. */
  onAbandon: (text: string) => void
}

/** Run voice input for one composer. */
export function useDictation(handlers: DictationHandlers) {
  const { settings, provider } = useVoiceSettings()
  const available = settings.enabled && provider !== undefined && provider.supported()
  const microphone = settings.microphoneChoice ? settings.microphone?.id : undefined
  const [phase, setPhaseState] = useState<DictationPhase>('idle')
  // Pointer events can arrive before React renders the phase they depend on.
  const phaseRef = useRef<DictationPhase>('idle')
  const pressRef = useRef<PressState>(IDLE_PRESS)
  const sessionRef = useRef<VoiceSession | null>(null)
  const handlersRef = useRef(handlers)

  useLayoutEffect(() => {
    handlersRef.current = handlers
  })

  const setPhase = useCallback((next: DictationPhase) => {
    phaseRef.current = next
    setPhaseState(next)
  }, [])

  const stop = useCallback(() => {
    if (!sessionRef.current) return
    setPhase('finishing')
    sessionRef.current.stop()
  }, [setPhase])

  const input = useCallback(
    ({ type }: DictationInput) => {
      if (!available || !provider || phaseRef.current === 'finishing') return
      const event: PressEvent =
        type === 'toggle'
          ? { type }
          : type === 'press'
            ? { type, at: performance.now() }
            : { type, at: performance.now(), listening: phaseRef.current === 'listening' }
      const { state, action } = pressGesture(pressRef.current, event)
      pressRef.current = state

      if (action === 'start') {
        setPhase('starting')
        sessionRef.current = provider.start({
          microphone,
          onListening: () => {
            if (phaseRef.current === 'starting') setPhase('listening')
          },
          onDone: ({ text, error }) => {
            sessionRef.current = null
            pressRef.current = pressGesture(pressRef.current, { type: 'ended' }).state
            setPhase('idle')
            if (text) handlersRef.current.onText(text)
            if (error) handlersRef.current.onError(error)
          },
        })
      } else if (action === 'stop') {
        stop()
      } else if (action === 'cancel') {
        sessionRef.current?.cancel()
        sessionRef.current = null
        setPhase('idle')
      }
    },
    [available, microphone, provider, setPhase, stop]
  )

  const active = phase !== 'idle'
  useEffect(() => {
    if (!active) return
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') stop()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [active, stop])

  useEffect(
    () => () => {
      const text = sessionRef.current?.cancel()
      sessionRef.current = null
      if (text) handlersRef.current.onAbandon(text)
    },
    []
  )

  return { available, phase, active, input }
}
