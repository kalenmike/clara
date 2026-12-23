import type { HookCallback, Options } from '@anthropic-ai/claude-agent-sdk'
import { linkThreadWorktree, unlinkThreadWorktree } from '@clara/adapter-runtime'

/**
 * Claude Code's own worktree tools do not know about Clara, so write the same
 * link `pnpm task session start` writes. The hook runs before the tool result
 * reaches the runtime, which then finds the link like any other.
 */
export function worktreeHooks(threadID: string): NonNullable<Options['hooks']> {
  const onWorktreeTool: HookCallback = async (input) => {
    if (input.hook_event_name !== 'PostToolUse') return {}
    const path = worktreePath(input.tool_response)
    if (!path) return {}
    if (input.tool_name === 'EnterWorktree') linkThreadWorktree(path, threadID)
    else if (input.tool_name === 'ExitWorktree') unlinkThreadWorktree(path, threadID)
    return {}
  }
  return { PostToolUse: [{ matcher: 'EnterWorktree|ExitWorktree', hooks: [onWorktreeTool] }] }
}

function worktreePath(response: unknown): string | undefined {
  if (!response || typeof response !== 'object') return undefined
  const path = (response as { worktreePath?: unknown }).worktreePath
  return typeof path === 'string' && path ? path : undefined
}
