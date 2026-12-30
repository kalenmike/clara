/** Leaf commands reachable from the shortcut leader. */
export type LeaderAction =
  | 'new-thread'
  | 'thread-list'
  | 'toggle-sidebar'
  | 'toggle-panel'
  | 'model-picker'
  | 'agent-settings'
  | 'compact'
  | 'thread-info'
  | 'files'
  | 'git'
  | 'tool-calls'
  | 'messages'
  | 'theme'
  | 'copy-reply'

type LeaderLeaf = {
  key: string
  label: string
  action: LeaderAction
}

export type LeaderBranch = {
  key: string
  label: string
  children: readonly LeaderNode[]
}

export type LeaderNode = LeaderLeaf | LeaderBranch

export function isLeaderBranch(node: LeaderNode): node is LeaderBranch {
  return 'children' in node
}
