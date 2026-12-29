import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { threadGitDirectory } from './thread-git-directory'

const thread = { location: { directory: '/work/repo' } } as ClaraThread

describe('threadGitDirectory', () => {
  it('prefers the worktree and falls back to the thread directory', () => {
    expect(threadGitDirectory({ ...thread, worktree: { directory: '/work/wt' } })).toBe('/work/wt')
    expect(threadGitDirectory(thread)).toBe('/work/repo')
  })

  it('keeps the worktree when the thread location moves to main', () => {
    expect(
      threadGitDirectory({
        ...thread,
        location: { directory: '/work/main' },
        worktree: { directory: '/work/wt' },
      })
    ).toBe('/work/wt')
  })
})
