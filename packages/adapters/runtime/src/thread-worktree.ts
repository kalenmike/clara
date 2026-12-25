import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

/** Names the adapter's thread ID to every command a harness process runs. */
export const THREAD_ID_ENV = 'CLARA_THREAD_ID'

/**
 * The file that links a worktree to the thread working in it. It lives in the
 * worktree's private Git directory, so it never shows in `git status` and
 * `git worktree remove` deletes it. `tools/cli/src/lib/worktree.mjs` writes the
 * same file.
 */
const THREAD_FILE = 'clara-thread'

/**
 * The linked worktree a thread is working in, or `undefined` when it works in
 * its own directory. The newest link wins. This runs after every tool call, so
 * it only reads files and never starts Git.
 */
export function threadWorktree(directory: string, threadID: string): string | undefined {
  const commonDir = gitCommonDirectory(directory)
  if (!commonDir) return undefined
  const root = join(commonDir, 'worktrees')
  let names: string[]
  try {
    names = readdirSync(root)
  } catch {
    return undefined
  }

  let newest: { path: string; at: number } | undefined
  for (const name of names) {
    const admin = join(root, name)
    const file = join(admin, THREAD_FILE)
    if (readTrimmed(file) !== threadID) continue
    const gitFile = readTrimmed(join(admin, 'gitdir'))
    if (!gitFile) continue
    const path = dirname(resolve(admin, gitFile))
    if (!existsSync(path)) continue
    const at = modifiedAt(file)
    if (!newest || at > newest.at) newest = { path, at }
  }
  if (!newest || samePath(newest.path, directory)) return undefined
  return newest.path
}

/** The repository a directory belongs to and all its linked worktrees, without starting Git. */
export function repositoryDirectories(directory: string): string[] {
  const commonDir = gitCommonDirectory(directory)
  if (!commonDir) return []
  const directories = basename(commonDir) === '.git' ? [dirname(commonDir)] : []
  const root = join(commonDir, 'worktrees')
  let names: string[] = []
  try {
    names = readdirSync(root)
  } catch {
    // A repository without linked worktrees has no such directory.
  }
  for (const name of names) {
    const gitFile = readTrimmed(join(root, name, 'gitdir'))
    if (gitFile) directories.push(dirname(resolve(root, name, gitFile)))
  }
  return directories
}

/** Link a worktree to a thread. Returns false when the path is not a linked worktree. */
export function linkThreadWorktree(path: string, threadID: string): boolean {
  const admin = worktreeGitDirectory(path)
  if (!admin) return false
  try {
    writeFileSync(join(admin, THREAD_FILE), `${threadID}\n`)
    return true
  } catch {
    return false
  }
}

/** Remove a thread's own link and leave a link another thread has taken over. */
export function unlinkThreadWorktree(path: string, threadID: string): void {
  const admin = worktreeGitDirectory(path)
  if (!admin) return
  const file = join(admin, THREAD_FILE)
  if (readTrimmed(file) === threadID) rmSync(file, { force: true })
}

/**
 * Reports when a thread's worktree changes. The first check of a thread only
 * reports a worktree, because having none is what a client already assumes.
 */
export class ThreadWorktreeTracker {
  private readonly current = new Map<string, string | undefined>()
  private readonly onChange: (threadID: string, worktree: string | undefined) => void

  constructor(onChange: (threadID: string, worktree: string | undefined) => void) {
    this.onChange = onChange
  }

  check(threadID: string, directory: string): void {
    const next = threadWorktree(directory, threadID)
    if (this.current.get(threadID) === next) return
    this.current.set(threadID, next)
    this.onChange(threadID, next)
  }
}

function gitCommonDirectory(directory: string): string | undefined {
  let current = resolve(directory)
  for (;;) {
    const entry = join(current, '.git')
    if (existsSync(entry)) {
      const admin = worktreeGitDirectory(current)
      if (!admin) return entry
      const common = readTrimmed(join(admin, 'commondir'))
      return common ? resolve(admin, common) : admin
    }
    const parent = dirname(current)
    if (parent === current) return undefined
    current = parent
  }
}

/** The private Git directory of a linked worktree, whose `.git` is a file. */
function worktreeGitDirectory(path: string): string | undefined {
  const match = /^gitdir:\s*(.+)$/m.exec(readTrimmed(join(path, '.git')) ?? '')
  return match?.[1] ? resolve(path, match[1].trim()) : undefined
}

function readTrimmed(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return undefined
  }
}

function modifiedAt(path: string): number {
  try {
    return statSync(path).mtimeMs
  } catch {
    return 0
  }
}

function samePath(left: string, right: string): boolean {
  try {
    return realpathSync(left) === realpathSync(right)
  } catch {
    return resolve(left) === resolve(right)
  }
}
