import type { LeaderNode } from '@/features/shortcuts/leader-tree'
import type { LeaderState } from '@/features/shortcuts/leader-sequence'

export type LeaderSnapshot =
  { active: false } | { active: true; items: readonly LeaderNode[]; path: readonly string[] }

const IDLE: LeaderSnapshot = { active: false }
let snapshot: LeaderSnapshot = IDLE
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function showLeaderLevel(state: LeaderState): void {
  snapshot = { active: true, items: state.items, path: state.path }
  emit()
}

export function hideLeader(): void {
  if (!snapshot.active) return
  snapshot = IDLE
  emit()
}

export function readLeaderSnapshot(): LeaderSnapshot {
  return snapshot
}

export function subscribeLeaderSnapshot(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
