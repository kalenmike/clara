import { LEADER_SHORTCUTS, leaderShortcutLabel } from '@/features/shortcuts/catalog'

const leader = leaderShortcutLabel()

/** The keyboard reference, as `[keys, action]`, in display order. */
export const SETTINGS_SHORTCUTS: ReadonlyArray<readonly [keys: string, action: string]> = [
  ...LEADER_SHORTCUTS.map((node): readonly [keys: string, action: string] => [
    `${leader} then ${node.key}`,
    node.label,
  ]),
  ['tab', 'Stage the next Plan/Act mode'],
  ['ctrl+p', 'Master Control'],
  ['ctrl+f', 'Find in thread or open file'],
  ['ctrl+t', 'Stage next model variant'],
  ['ctrl+shift+space', 'Hold to talk and send; tap to dictate'],
  ['alt+1..5', 'Switch to a Spaces slot'],
  ['shift+enter', 'New line'],
]
