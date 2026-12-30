import { primaryShiftShortcutLabel } from '@/lib/keyboard'
import type { LeaderNode } from '@/features/shortcuts/leader-tree'

/** The letter in the global leader chord, paired with Ctrl or Command and Shift. */
const LEADER_KEY = 'X'

/**
 * Leader commands, as a tree so a branch can later open its own level of
 * hints. Each key is shown as the next key after the leader.
 */
export const LEADER_SHORTCUTS: readonly LeaderNode[] = [
  { key: 'n', label: 'New thread', action: 'new-thread' },
  { key: 'l', label: 'Thread list', action: 'thread-list' },
  { key: 'b', label: 'Toggle sidebar', action: 'toggle-sidebar' },
  { key: 'p', label: 'Toggle side panel', action: 'toggle-panel' },
  { key: 'm', label: 'Model picker', action: 'model-picker' },
  { key: 'a', label: 'Mode and agent settings', action: 'agent-settings' },
  { key: 'c', label: 'Compact thread', action: 'compact' },
  { key: 's', label: 'Thread info', action: 'thread-info' },
  { key: 'f', label: 'Files', action: 'files' },
  { key: 'g', label: 'Git changes', action: 'git' },
  { key: '`', label: 'Tool Calls', action: 'tool-calls' },
  { key: 'h', label: 'Collapse messages', action: 'messages' },
  { key: 't', label: 'Toggle light/dark', action: 'theme' },
  { key: 'y', label: 'Copy last reply', action: 'copy-reply' },
]

/** The leader chord as shown on this platform. */
export function leaderShortcutLabel(): string {
  return primaryShiftShortcutLabel(LEADER_KEY)
}
