import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import {
  createDictationSession,
  registerActiveDictation,
  type DictationHandlers,
  type DictationSession,
} from './dictation-controller'
import { useVoiceSettings } from './use-voice-settings'

export type { DictationCompletion, DictationInput, DictationPhase } from './dictation-controller'

/** Run voice input for one composer. */
export function useDictation(handlers: DictationHandlers) {
  const { settings, provider } = useVoiceSettings()
  const available = settings.enabled && provider !== undefined && provider.supported()
  const microphone = settings.microphoneChoice ? settings.microphone?.id : undefined
  const sessionRef = useRef<DictationSession | null>(null)
  if (!sessionRef.current) {
    sessionRef.current = createDictationSession({
      available,
      ...(provider ? { provider } : {}),
      ...(microphone ? { microphone } : {}),
      handlers,
    })
  }
  const session = sessionRef.current

  useLayoutEffect(() => {
    session.update({
      available,
      ...(provider ? { provider } : {}),
      ...(microphone ? { microphone } : {}),
      handlers,
    })
  })

  const phase = useSyncExternalStore(
    session.subscribe,
    session.controller.getPhase,
    session.controller.getPhase
  )

  useLayoutEffect(() => registerActiveDictation(session.controller), [session])

  const active = phase !== 'idle'
  useEffect(() => {
    if (!active) return
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') session.controller.stop()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [active, session])

  useEffect(() => () => session.dispose(), [session])

  return { available, phase, active, input: session.controller.input }
}
