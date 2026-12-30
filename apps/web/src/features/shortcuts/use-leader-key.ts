import { useEffect } from 'react'
import { runLeaderAction } from '@/features/shortcuts/leader-commands'
import { createLeaderKeyController } from '@/features/shortcuts/leader-controller'
import { hideLeader, showLeaderLevel } from '@/features/shortcuts/leader-store'

/**
 * App-wide leader listener. It sits in capture phase so the chord also works
 * inside the composer, terminal, editors, and open overlays. The current level
 * is published to the hint store and the two-second timer covers the whole
 * sequence.
 */
export function useLeaderKey() {
  useEffect(() => {
    const controller = createLeaderKeyController({
      onLevel: showLeaderLevel,
      onHide: hideLeader,
      run: runLeaderAction,
    })
    const onKeyDown = (event: KeyboardEvent) => controller.handleKeyDown(event)

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', controller.cancel)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', controller.cancel)
      controller.cancel()
    }
  }, [])
}
