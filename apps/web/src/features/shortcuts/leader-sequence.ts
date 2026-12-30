import {
  isLeaderBranch,
  type LeaderAction,
  type LeaderNode,
} from '@/features/shortcuts/leader-tree'

export const LEADER_TIMEOUT_MS = 2000

export type LeaderState = {
  items: readonly LeaderNode[]
  path: readonly string[]
}

export type LeaderStep =
  | { kind: 'level'; state: LeaderState }
  | { kind: 'action'; action: LeaderAction }
  | { kind: 'none' }

export type LeaderKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'defaultPrevented'
>

/** The leader chord is the primary modifier plus Shift plus X. */
export function isLeaderShortcut(event: LeaderKeyEvent): boolean {
  if (event.defaultPrevented || event.isComposing) return false
  if (event.altKey || !event.shiftKey) return false
  if (!event.ctrlKey && !event.metaKey) return false
  return event.key.toLowerCase() === 'x'
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph', 'OS'])

/** Pressing a modifier alone must not resolve or cancel an armed leader. */
export function isModifierKey(key: string): boolean {
  return MODIFIER_KEYS.has(key)
}

export function startLeader(root: readonly LeaderNode[]): LeaderState {
  return { items: root, path: [] }
}

/** Advance one key from the current level, descending into a branch when needed. */
export function stepLeader(state: LeaderState, key: string): LeaderStep {
  const normalized = key.toLowerCase()
  const node = state.items.find((item) => item.key.toLowerCase() === normalized)
  if (!node) return { kind: 'none' }
  if (isLeaderBranch(node)) {
    return {
      kind: 'level',
      state: {
        items: node.children,
        path: [...state.path, node.key],
      },
    }
  }
  return { kind: 'action', action: node.action }
}
