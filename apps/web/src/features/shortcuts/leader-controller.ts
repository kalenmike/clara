import { LEADER_SHORTCUTS } from '@/features/shortcuts/catalog'
import {
  isLeaderShortcut,
  isModifierKey,
  LEADER_TIMEOUT_MS,
  startLeader,
  stepLeader,
  type LeaderState,
} from '@/features/shortcuts/leader-sequence'
import type { LeaderAction, LeaderNode } from '@/features/shortcuts/leader-tree'

type LeaderKeyControllerOptions = {
  onLevel(state: LeaderState): void
  onHide(): void
  run(action: LeaderAction): void
  root?: readonly LeaderNode[]
}

export type LeaderKeyController = {
  handleKeyDown(event: KeyboardEvent): void
  cancel(): void
}

/** The leader sequence and its two-second timer, independent of React. */
export function createLeaderKeyController({
  onLevel,
  onHide,
  run,
  root = LEADER_SHORTCUTS,
}: LeaderKeyControllerOptions): LeaderKeyController {
  let state: LeaderState | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  const end = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    if (state) {
      state = null
      onHide()
    }
  }

  const armTimer = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      state = null
      onHide()
    }, LEADER_TIMEOUT_MS)
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || event.defaultPrevented) return

    if (isLeaderShortcut(event)) {
      event.preventDefault()
      if (event.repeat) return
      state = startLeader(root)
      onLevel(state)
      armTimer()
      return
    }

    if (!state) return
    if (isModifierKey(event.key)) return

    // Another chord asks for its own shortcut instead of a leader command.
    if (event.ctrlKey || event.metaKey || event.altKey) {
      end()
      return
    }

    event.preventDefault()
    if (event.repeat) return

    const next = stepLeader(state, event.key)
    if (next.kind === 'level') {
      state = next.state
      onLevel(state)
      armTimer()
      return
    }

    end()
    if (next.kind === 'action') run(next.action)
  }

  return { handleKeyDown, cancel: end }
}
