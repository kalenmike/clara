import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { HookInput } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraEvent } from '@clara/api-contract'
import { linkThreadWorktree, threadWorktree } from '@clara/adapter-runtime'
import { EventBus } from '@clara/adapter-runtime'
import { ClaudeRuntime } from '../src/runtime.ts'
import { ThreadStore } from '../src/store.ts'
import { ThreadService } from '../src/threads.ts'
import { worktreeHooks } from '../src/worktree-hooks.ts'
import { FakeClaudeGateway } from './fake-claude.ts'

function repository() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'clara-claude-worktree-')))
  const repo = join(root, 'repo')
  const worktree = join(root, 'worktrees', 'fix')
  mkdirSync(repo)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
  git('init', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  git('commit', '--allow-empty', '-m', 'initial')
  return { root, repo, worktree, git }
}

describe('Claude thread worktrees', () => {
  it('follows a worktree a tool call creates, then removes', async () => {
    const { root, repo, worktree, git } = repository()
    const gateway = new FakeClaudeGateway()
    const events = new EventBus()
    const received: ClaraEvent[] = []
    events.subscribe((event) => received.push(event))
    const threads = new ThreadService(
      gateway,
      new ThreadStore(join(root, 'threads.json')),
      '0.1.0',
      (event) => events.publish(event)
    )
    const runtime = new ClaudeRuntime(gateway, threads, events, {})
    const thread = await threads.create({ location: { directory: repo } })
    const changes = () =>
      received
        .filter((event) => event.type === 'thread.worktree.changed')
        .map((event) => event.data.worktree)

    gateway.script = (_request, emit, input) => {
      if (input.text === 'start') {
        git('worktree', 'add', '-b', 'task/fix', worktree)
        linkThreadWorktree(worktree, thread.id)
      } else {
        git('worktree', 'remove', worktree)
      }
      emit({ type: 'tool-result', toolID: 'tool', content: '', isError: false })
      emit({
        type: 'result',
        subtype: 'success',
        sessionId: thread.id,
        costUsd: 0,
        usage: { input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        modelUsage: {},
        errors: [],
        aborted: false,
      })
    }

    await runtime.prompt(thread.id, { text: 'start' })
    await vi.waitFor(() => expect(changes()).toEqual([{ directory: worktree }]))
    expect(await threads.get(thread.id)).toMatchObject({
      location: { directory: repo },
      harnessProjectID: repo,
      worktree: { directory: worktree },
    })
    expect((await threads.list({})).data[0]?.worktree).toEqual({ directory: worktree })

    await runtime.prompt(thread.id, { text: 'close' })
    await vi.waitFor(() => expect(changes()).toEqual([{ directory: worktree }, null]))
    expect((await threads.get(thread.id)).worktree).toBeUndefined()
    expect(gateway.opened).toHaveLength(1)
  })

  it('links the worktree Claude Code enters itself', async () => {
    const { repo, worktree, git } = repository()
    git('worktree', 'add', '-b', 'task/fix', worktree)
    const hook = worktreeHooks('thread-1').PostToolUse?.[0]?.hooks[0]
    const run = (tool_name: string, tool_response: unknown) =>
      hook?.({ hook_event_name: 'PostToolUse', tool_name, tool_response } as HookInput, 'tool', {
        signal: new AbortController().signal,
      })

    expect(await run('EnterWorktree', 'unexpected text')).toEqual({})
    expect(threadWorktree(repo, 'thread-1')).toBeUndefined()
    await run('EnterWorktree', { worktreePath: worktree, message: '' })
    expect(threadWorktree(repo, 'thread-1')).toBe(worktree)
    await run('ExitWorktree', { action: 'keep', worktreePath: worktree, message: '' })
    expect(threadWorktree(repo, 'thread-1')).toBeUndefined()
  })
})
