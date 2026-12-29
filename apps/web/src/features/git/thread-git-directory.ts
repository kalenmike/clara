import type { ClaraThread } from '@clara/api-contract'

/**
 * Where Git views and Files read a thread. A linked worktree wins while it exists, regardless of
 * the thread's current location. OpenCode, Codex, Claude Code, Pi, and Antigravity can report a
 * worktree separately from `location`.
 */
export function threadGitDirectory(thread: ClaraThread): string {
  return thread.worktree?.directory ?? thread.location.directory
}
