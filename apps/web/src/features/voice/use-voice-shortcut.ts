import { useEffect, useRef, type RefObject } from 'react'
import type { DictationInput } from './dictation-controller'
import {
  canUseVoiceShortcut,
  isVoiceShortcut,
  VOICE_SHORTCUT_YIELD_SELECTOR,
} from './voice-shortcut'

/** Run the microphone button's hold and tap gestures from the thread shortcut. */
export function useVoiceShortcut({
  enabled,
  editable,
  input,
}: {
  enabled: boolean
  editable: RefObject<HTMLElement | null>
  input: (input: DictationInput) => void
}) {
  const stateRef = useRef({ enabled, input })
  stateRef.current = { enabled, input }

  useEffect(() => {
    let holding = false

    const interrupt = () => {
      if (!holding) return
      holding = false
      stateRef.current.input({ type: 'interrupt' })
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (holding) {
        if (event.code === 'Space') event.preventDefault()
        return
      }
      if (event.repeat || !isVoiceShortcut(event)) return
      if (!stateRef.current.enabled) return
      if (!canUseVoiceShortcut(event.target, editable.current)) return
      if (document.querySelector(VOICE_SHORTCUT_YIELD_SELECTOR)) return

      event.preventDefault()
      holding = true
      stateRef.current.input({ type: 'press' })
    }

    const onKeyUp = (event: KeyboardEvent) => {
      if (!holding || event.code !== 'Space') return
      event.preventDefault()
      holding = false
      stateRef.current.input({ type: 'release' })
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') interrupt()
    }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', interrupt)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', interrupt)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [editable])
}
