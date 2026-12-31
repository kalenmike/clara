import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  StorageCache,
  measureDirectory,
  parseWorktreeList,
  resolveClaraPaths,
} from '../src/storage.mjs'
import { fakeSpawn } from './helpers.mjs'

const tempDirs = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(prefix = 'clara-dev-storage-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

describe('Clara storage paths', () => {
  it('honours explicit Clara paths and XDG homes', () => {
    expect(
      resolveClaraPaths({
        env: { CLARA_CONFIG_DIR: '/tmp/custom/config', CLARA_DATA_DIR: '/tmp/custom/data' },
        home: '/home/me',
      })
    ).toEqual({
      configDir: '/tmp/custom/config',
      dataDir: '/tmp/custom/data',
    })
    expect(
      resolveClaraPaths({
        env: { XDG_CONFIG_HOME: '/tmp/xdg-config', XDG_DATA_HOME: '/tmp/xdg-data' },
        home: '/home/me',
      })
    ).toEqual({
      configDir: '/tmp/xdg-config/clara',
      dataDir: '/tmp/xdg-data/clara',
    })
    expect(resolveClaraPaths({ env: {}, home: '/home/me' })).toEqual({
      configDir: '/home/me/.config/clara',
      dataDir: '/home/me/.local/share/clara',
    })
  })

  it('parses configured and detached git worktrees', () => {
    expect(
      parseWorktreeList(`worktree /work/clara
HEAD abc123
branch refs/heads/main

worktree /work/clara-worktrees/fix
HEAD def456
branch refs/heads/task/fix

worktree /work/clara-worktrees/detached
HEAD 789abc
detached
`)
    ).toEqual([
      { path: '/work/clara', branch: 'main', commit: 'abc123' },
      { path: '/work/clara-worktrees/fix', branch: 'task/fix', commit: 'def456' },
      { path: '/work/clara-worktrees/detached', commit: '789abc', detached: true },
    ])
  })
})

describe('measureDirectory', () => {
  it('sums file bytes recursively without following symlinks', async () => {
    const root = tempDir()
    const nested = join(root, 'nested')
    mkdirSync(nested)
    writeFileSync(join(root, 'top.txt'), '12345')
    writeFileSync(join(nested, 'child.txt'), '1234567')
    symlinkSync(join(root, 'top.txt'), join(root, 'link.txt'))
    expect(await measureDirectory(root)).toEqual({
      exists: true,
      bytes: 12,
      files: 2,
      directories: 1,
    })
  })

  it('reports a missing folder without failing', async () => {
    expect(await measureDirectory(join(tempDir(), 'missing'))).toEqual({
      exists: false,
      bytes: 0,
      files: 0,
    })
  })
})

describe('StorageCache', () => {
  function layout() {
    const base = tempDir()
    const root = join(base, 'repo')
    const config = join(base, 'config')
    const data = join(base, 'data')
    const worktree = join(base, 'worktrees', 'fix')
    for (const dir of [root, config, data, worktree]) mkdirSync(dir, { recursive: true })
    writeFileSync(join(root, 'root.txt'), '12345')
    writeFileSync(join(config, 'config.json'), '123')
    writeFileSync(join(data, 'clara.db'), '1234567')
    writeFileSync(join(worktree, 'worktree.txt'), '123456789')
    return { base, root, config, data, worktree }
  }

  it('includes config, data, repository, and each configured worktree', async () => {
    const paths = layout()
    const gitOutput = `worktree ${paths.root}
HEAD aaa
branch refs/heads/main

worktree ${paths.worktree}
HEAD bbb
branch refs/heads/task/fix
`
    const spawnImpl = fakeSpawn(({ command, args }) => {
      expect(command).toBe('git')
      expect(args).toEqual(['worktree', 'list', '--porcelain'])
      return { code: 0, stdout: gitOutput }
    })
    let changes = 0
    const cache = new StorageCache({
      root: paths.root,
      env: { CLARA_CONFIG_DIR: paths.config, CLARA_DATA_DIR: paths.data },
      home: paths.base,
      spawnImpl,
      now: () => Date.parse('2026-12-31T09:00:00Z'),
      onChange: () => {
        changes += 1
      },
    })

    const pending = cache.refresh()
    expect(cache.snapshot().state).toBe('loading')
    await pending
    const snapshot = cache.snapshot()
    expect(snapshot).toMatchObject({
      state: 'ready',
      checkedAt: '2026-12-31T09:00:00.000Z',
      totalBytes: 24,
      totalFiles: 4,
    })
    expect(snapshot.locations).toEqual([
      {
        id: 'clara-config',
        kind: 'config',
        label: 'Clara config',
        path: paths.config,
        exists: true,
        bytes: 3,
        files: 1,
        directories: 0,
      },
      {
        id: 'clara-data',
        kind: 'data',
        label: 'Clara local data',
        path: paths.data,
        exists: true,
        bytes: 7,
        files: 1,
        directories: 0,
      },
      {
        id: 'repository',
        kind: 'repository',
        label: 'Repository',
        path: paths.root,
        exists: true,
        bytes: 5,
        files: 1,
        directories: 0,
      },
      {
        id: `worktree:${paths.worktree}`,
        kind: 'worktree',
        label: 'task/fix',
        name: 'fix',
        path: paths.worktree,
        branch: 'task/fix',
        exists: true,
        bytes: 9,
        files: 1,
        directories: 0,
      },
    ])
    expect(snapshot.warning).toBeUndefined()
    expect(changes).toBeGreaterThanOrEqual(2)
  })

  it('falls back to the checkout root when git worktrees are unavailable', async () => {
    const paths = layout()
    const spawnImpl = fakeSpawn(() => ({ code: 1, stderr: 'not a git repository\n' }))
    const cache = new StorageCache({
      root: paths.root,
      env: {
        CLARA_CONFIG_DIR: join(paths.base, 'missing-config'),
        CLARA_DATA_DIR: join(paths.base, 'missing-data'),
      },
      home: paths.base,
      spawnImpl,
    })
    await cache.refresh()
    const snapshot = cache.snapshot()
    expect(snapshot.state).toBe('ready')
    expect(snapshot.warning).toContain('Git worktree discovery failed')
    expect(snapshot.locations).toHaveLength(3)
    expect(snapshot.locations[0]).toMatchObject({ kind: 'config', exists: false, bytes: 0 })
    expect(snapshot.locations[1]).toMatchObject({ kind: 'data', exists: false, bytes: 0 })
    expect(snapshot.locations[2]).toMatchObject({
      kind: 'repository',
      path: paths.root,
      bytes: 5,
    })
  })
})
