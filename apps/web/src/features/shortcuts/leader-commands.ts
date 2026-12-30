import type { LeaderAction } from '@/features/shortcuts/leader-tree'

export type LeaderCommandSource = {
  run(action: LeaderAction): boolean
}

const sources: LeaderCommandSource[] = []

export function registerLeaderCommandSource(source: LeaderCommandSource): () => void {
  sources.push(source)
  return () => {
    const index = sources.indexOf(source)
    if (index !== -1) sources.splice(index, 1)
  }
}

/** Run the most recently registered handler for an action, if one is mounted. */
export function runLeaderAction(action: LeaderAction): boolean {
  for (let index = sources.length - 1; index >= 0; index -= 1) {
    if (sources[index]?.run(action)) return true
  }
  return false
}
