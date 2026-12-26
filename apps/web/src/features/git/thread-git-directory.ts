import type { ClaraThread } from '@clara/api-contract'

/**
 * Where Git views and Files read a thread. OpenCode moves its session into a worktree, so
 * `location` is enough. Claude Code, Pi, Antigravity, and Codex can stay where they started and report
 * the worktree separately.
 */
export function threadGitDirectory(thread: ClaraThread): string {
  return thread.worktree?.directory ?? thread.location.directory
}
