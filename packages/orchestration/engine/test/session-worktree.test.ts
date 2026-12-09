import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { compileWrapperRun, defaultConfigPath, loadCatalog } from '../src/index.ts'

const dirs: string[] = []
const RUN_ID = '7'

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-session-'))
  dirs.push(dir)
  return dir
}

function gitEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 'Clara Test',
    GIT_AUTHOR_EMAIL: 'clara-test@example.invalid',
    GIT_COMMITTER_NAME: 'Clara Test',
    GIT_COMMITTER_EMAIL: 'clara-test@example.invalid',
    ...extra,
  }
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, env: gitEnv(), encoding: 'utf8' })
  if (result.status !== 0) throw new Error(result.stderr || result.stdout)
  return result.stdout
}

function wrapperCommands(): {
  start: string
  reconcile: string
  merge: string
  cleanup: string
} {
  const config = defaultConfigPath()
  if (!config) throw new Error('the bundled default config is missing')
  const run = compileWrapperRun(loadCatalog(config), 'std:session/worktree')
  const work = run.root.children?.find((child) => child.name === 'work')
  const command = (name: string): string => {
    const node =
      run.root.children?.find((child) => child.name === name) ??
      work?.children?.find((child) => child.name === name)
    const value = node?.script?.command
    if (!value) throw new Error(`${name} has no command`)
    return value
  }
  return {
    start: command('start_session'),
    reconcile: command('reconcile'),
    merge: command('merge'),
    cleanup: command('remove_session'),
  }
}

function runCommand(
  command: string,
  cwd: string,
  extraEnv: NodeJS.ProcessEnv = {}
): ReturnType<typeof spawnSync> {
  return spawnSync('/bin/sh', ['-c', command], {
    cwd,
    env: gitEnv({
      CLARA_RUN_ID: RUN_ID,
      CLARA_WORKSPACE: cwd,
      CLARA_WORKTREES_DIR: '',
      ...extraEnv,
    }),
    encoding: 'utf8',
  })
}

function start(workspace: string, extraEnv: NodeJS.ProcessEnv = {}) {
  return runCommand(wrapperCommands().start, workspace, extraEnv)
}

function created(result: ReturnType<typeof start>): {
  path: string
  branch: string
  primary: string
} {
  return JSON.parse(result.stdout) as { path: string; branch: string; primary: string }
}

describe('session worktree start', () => {
  it('initializes an empty workspace and creates the worktree beside it', () => {
    const root = tempDir()
    const workspace = join(root, 'demo')
    mkdirSync(workspace)

    const result = start(workspace)

    expect(result.status, result.stderr).toBe(0)
    const worktree = created(result)
    expect(worktree.path).toBe(join(root, 'demo-worktrees', `run-${RUN_ID}`))
    expect(worktree.branch).toBe(`task/run-${RUN_ID}`)
    expect(worktree.primary).toBe(realpathSync(workspace))
    expect(existsSync(join(workspace, '.git'))).toBe(true)
    expect(existsSync(worktree.path)).toBe(true)
    expect(git(workspace, 'rev-list', '--count', 'HEAD').trim()).toBe('1')
  })

  it('refuses a non-empty workspace that is not a git repository', () => {
    const root = tempDir()
    const workspace = join(root, 'demo')
    mkdirSync(workspace)
    writeFileSync(join(workspace, 'README.md'), 'hello\n')

    const result = start(workspace)

    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/not a git repository and is not empty/)
    expect(existsSync(join(workspace, '.git'))).toBe(false)
    expect(existsSync(join(root, 'demo-worktrees'))).toBe(false)
  })

  it('leaves an existing repository and its HEAD unchanged', () => {
    const root = tempDir()
    const workspace = join(root, 'demo')
    mkdirSync(workspace)
    git(workspace, 'init', '-b', 'main')
    writeFileSync(join(workspace, 'README.md'), 'hello\n')
    git(workspace, 'add', 'README.md')
    git(workspace, 'commit', '-q', '-m', 'chore: baseline')
    const before = git(workspace, 'rev-parse', 'HEAD').trim()

    const result = start(workspace)

    expect(result.status, result.stderr).toBe(0)
    expect(git(workspace, 'rev-parse', 'HEAD').trim()).toBe(before)
    expect(created(result).path).toBe(join(root, 'demo-worktrees', `run-${RUN_ID}`))
  })
})

describe('session worktree baseline and guards', () => {
  it('creates a baseline commit for an empty repository with no commits', () => {
    const workspace = join(tempDir(), 'demo')
    mkdirSync(workspace)
    git(workspace, 'init', '-b', 'main')

    const result = start(workspace)

    expect(result.status, result.stderr).toBe(0)
    expect(git(workspace, 'rev-list', '--count', 'HEAD').trim()).toBe('1')
    expect(existsSync(created(result).path)).toBe(true)
  })

  it('refuses a repository with no commits and untracked files', () => {
    const workspace = join(tempDir(), 'demo')
    mkdirSync(workspace)
    git(workspace, 'init', '-b', 'main')
    writeFileSync(join(workspace, 'README.md'), 'hello\n')

    const result = start(workspace)

    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/has no commits and the working tree is not empty/)
    expect(spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: workspace }).status).not.toBe(
      0
    )
  })

  it('refuses to initialize the home directory', () => {
    const home = tempDir()

    const result = start(home, { HOME: realpathSync(home) })

    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/refusing to initialize a git repository/)
    expect(existsSync(join(home, '.git'))).toBe(false)
  })

  it('uses CLARA_WORKTREES_DIR as the worktree root', () => {
    const root = tempDir()
    const workspace = join(root, 'demo')
    const base = join(root, 'custom')
    mkdirSync(workspace)

    const result = start(workspace, { CLARA_WORKTREES_DIR: base })

    expect(result.status, result.stderr).toBe(0)
    expect(created(result).path).toBe(join(base, `run-${RUN_ID}`))
  })
})

describe('session worktree lifecycle', () => {
  it('merges the session work into the primary and removes the worktree', () => {
    const root = tempDir()
    const workspace = join(root, 'demo')
    mkdirSync(workspace)
    const commands = wrapperCommands()

    const started = runCommand(commands.start, workspace)
    expect(started.status, started.stderr).toBe(0)
    const worktree = created(started).path

    writeFileSync(join(worktree, 'app.txt'), 'done\n')
    git(worktree, 'add', 'app.txt')
    git(worktree, 'commit', '-q', '-m', 'feat: add app')

    const reconciled = runCommand(commands.reconcile, worktree)
    expect(reconciled.status, reconciled.stderr).toBe(0)

    const merged = runCommand(commands.merge, worktree)
    expect(merged.status, merged.stderr).toBe(0)
    expect(readFileSync(join(workspace, 'app.txt'), 'utf8')).toBe('done\n')

    const cleaned = runCommand(commands.cleanup, workspace)
    expect(cleaned.status, cleaned.stderr).toBe(0)
    expect(existsSync(worktree)).toBe(false)
    expect(git(workspace, 'branch', '--list', `task/run-${RUN_ID}`).trim()).toBe('')
  })
})
