// Shared Git and checkout helpers for repository task workflows.

import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { root as repoRoot } from './router.mjs'

function parseWorktreeList(output) {
  return output
    .split(/\r?\n\r?\n/)
    .map((block) => {
      const lines = block.trim().split(/\r?\n/)
      const worktree = lines.find((line) => line.startsWith('worktree '))
      if (!worktree) return undefined
      const branch = lines.find((line) => line.startsWith('branch '))
      return {
        path: worktree.slice('worktree '.length),
        branch: branch ? branch.slice('branch '.length).replace(/^refs\/heads\//, '') : undefined,
      }
    })
    .filter(Boolean)
}

export function readContext(cwd = process.cwd()) {
  const current = resolve(gitOutput(['rev-parse', '--show-toplevel'], cwd).trim())
  const worktrees = parseWorktreeList(gitOutput(['worktree', 'list', '--porcelain'], current))
  const primary = worktrees[0]
  if (!primary) throw new Error('Could not determine the primary git worktree.')

  return {
    current,
    primary: { ...primary, path: resolve(primary.path) },
    worktrees,
  }
}

export function gitOutput(args, cwd = repoRoot) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.error) throw new Error(`git ${args.join(' ')}: ${result.error.message}`)
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || `git ${args.join(' ')} failed`).trim())
  }
  return result.stdout
}

export function git(args, cwd = repoRoot, { allowFailure = false } = {}) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.error) throw new Error(`git ${args.join(' ')}: ${result.error.message}`)

  const ok = result.status === 0
  if (!ok && !allowFailure) {
    throw new Error((result.stderr || result.stdout || `git ${args.join(' ')} failed`).trim())
  }

  return {
    ok,
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  }
}
