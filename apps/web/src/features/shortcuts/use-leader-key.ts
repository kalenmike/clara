import { useEffect } from 'react'
import { runLeaderAction } from '@/features/shortcuts/leader-commands'
import { createLeaderKeyController } from '@/features/shortcuts/leader-controller'
import { hideLeader, showLeaderLevel } from '@/features/shortcuts/leader-store'
import { readShortcutHints, subscribeShortcutHints } from '@/features/shortcuts/shortcut-hints'

/**
 * App-wide leader listener. It sits in capture phase so the chord also works
 * inside the composer, terminal, editors, and open overlays. The current level
 * is published to the hint store. Visible hints wait for a command or Escape;
 * with hints off, the two-second timer covers the whole sequence.
 */
export function useLeaderKey() {
  useEffect(() => {
    const controller = createLeaderKeyController({
      onLevel: showLeaderLevel,
      onHide: hideLeader,
      run: runLeaderAction,
      isPersistent: readShortcutHints,
    })
    const onKeyDown = (event: KeyboardEvent) => controller.handleKeyDown(event)

    // Never leave an untimed leader armed after its panel is switched off.
    const unsubscribeHints = subscribeShortcutHints(() => {
      if (!readShortcutHints()) controller.cancel()
    })

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', controller.handleBlur)
    return () => {
      unsubscribeHints()
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', controller.handleBlur)
      controller.cancel()
    }
  }, [])
}
