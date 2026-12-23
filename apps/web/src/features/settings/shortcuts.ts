/** The keyboard reference, as `[keys, action]`, in display order. */
export const SETTINGS_SHORTCUTS: ReadonlyArray<readonly [keys: string, action: string]> = [
  ['ctrl+x then n', 'New thread'],
  ['ctrl+x then l', 'Thread list'],
  ['ctrl+x then m', 'Model picker'],
  ['ctrl+x then a', 'Agent picker'],
  ['ctrl+x then c', 'Compact thread'],
  ['ctrl+x then s', 'Thread info'],
  ['ctrl+x then g', 'Git changes'],
  ['ctrl+x then `', 'Tool Calls'],
  ['ctrl+x then h', 'Collapse messages'],
  ['ctrl+x then t', 'Toggle light/dark mode'],
  ['ctrl+x then y', 'Copy last reply'],
  ['tab', 'Stage the next Plan/Act mode'],
  ['ctrl+f', 'Find in thread or open file'],
  ['ctrl+t', 'Stage next model variant'],
  ['alt+1..5', 'Switch to a Spaces slot'],
  ['shift+enter', 'New line'],
]
