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
  /** While true, the sequence waits for a command or Escape instead of expiring. */
  isPersistent?: () => boolean
  root?: readonly LeaderNode[]
}

export type LeaderKeyController = {
  handleKeyDown(event: KeyboardEvent): void
  handleBlur(): void
  cancel(): void
}

/**
 * The leader sequence, independent of React. It expires after two seconds unless
 * it is persistent, which is the case while the hint panel is showing.
 */
export function createLeaderKeyController({
  onLevel,
  onHide,
  run,
  isPersistent = () => false,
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
    timer = undefined
    if (isPersistent()) return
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

    if (event.key === 'Escape') {
      end()
      return
    }

    const next = stepLeader(state, event.key)
    if (next.kind === 'level') {
      state = next.state
      onLevel(state)
      armTimer()
      return
    }

    // A mistyped key leaves the visible hints open for another try.
    if (next.kind === 'none' && isPersistent()) return

    end()
    if (next.kind === 'action') run(next.action)
  }

  const handleBlur = () => {
    if (!isPersistent()) end()
  }

  return { handleKeyDown, handleBlur, cancel: end }
}
