// Background folder-size collection for the Storage tab. Sizes are cached so
// the regular state refresh does not walk the checkout and every worktree.

import { lstat, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { runCaptured } from './process.mjs'

const WORKTREE_TIMEOUT_MS = 5_000
const LOCATION_CONCURRENCY = 4

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

export function resolveClaraPaths({ env = process.env, home = homedir() } = {}) {
  const configDir =
    env.CLARA_CONFIG_DIR?.trim() ||
    join(env.XDG_CONFIG_HOME?.trim() || join(home, '.config'), 'clara')
  const dataDir =
    env.CLARA_DATA_DIR?.trim() ||
    join(env.XDG_DATA_HOME?.trim() || join(home, '.local', 'share'), 'clara')
  return { configDir: resolve(configDir), dataDir: resolve(dataDir) }
}

export function parseWorktreeList(output) {
  return String(output ?? '')
    .split(/\r?\n\r?\n/)
    .map((block) => {
      const lines = block
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
      const worktreeLine = lines.find((line) => line.startsWith('worktree '))
      if (!worktreeLine) return null
      const rawPath = worktreeLine.slice('worktree '.length).trim()
      if (!rawPath) return null
      const branchLine = lines.find((line) => line.startsWith('branch '))
      const headLine = lines.find((line) => line.startsWith('HEAD '))
      return {
        path: resolve(rawPath),
        ...(branchLine
          ? { branch: branchLine.slice('branch '.length).replace(/^refs\/heads\//, '') }
          : {}),
        ...(headLine ? { commit: headLine.slice('HEAD '.length) } : {}),
        ...(lines.includes('detached') ? { detached: true } : {}),
        ...(lines.includes('bare') ? { bare: true } : {}),
      }
    })
    .filter(Boolean)
}

async function resolveStorageLocations({
  root,
  env = process.env,
  home = homedir(),
  platform = process.platform,
  spawnImpl,
} = {}) {
  const resolvedRoot = resolve(root ?? process.cwd())
  const { configDir, dataDir } = resolveClaraPaths({ env, home })
  let repositoryPath = resolvedRoot
  let worktrees = []
  let warning = ''

  const result = await runCaptured({
    command: 'git',
    args: ['worktree', 'list', '--porcelain'],
    cwd: resolvedRoot,
    env,
    platform,
    spawnImpl,
    timeoutMs: WORKTREE_TIMEOUT_MS,
    maxBytes: 128 * 1024,
  })
  if (result.ok) {
    const parsed = parseWorktreeList(result.output)
    if (parsed.length > 0) {
      repositoryPath = parsed[0].path
      worktrees = parsed.slice(1)
    } else {
      warning = 'Git did not report any worktrees.'
    }
  } else {
    warning = result.timedOut
      ? 'Git worktree discovery timed out.'
      : `Git worktree discovery failed: ${
          result.error ||
          String(result.output ?? '')
            .trim()
            .split(/\r?\n/)
            .slice(-2)
            .join(' ') ||
          'git exited without an error message.'
        }`
  }

  const seen = new Set([repositoryPath])
  const locations = [
    { id: 'clara-config', kind: 'config', label: 'Clara config', path: configDir },
    { id: 'clara-data', kind: 'data', label: 'Clara local data', path: dataDir },
    { id: 'repository', kind: 'repository', label: 'Repository', path: repositoryPath },
  ]
  for (const worktree of worktrees) {
    if (!worktree.path || seen.has(worktree.path)) continue
    seen.add(worktree.path)
    const name = basename(worktree.path)
    locations.push({
      id: `worktree:${worktree.path}`,
      kind: 'worktree',
      label: worktree.branch || name,
      name,
      path: worktree.path,
      ...(worktree.branch ? { branch: worktree.branch } : {}),
      ...(worktree.detached ? { detached: true } : {}),
    })
  }

  return { locations, ...(warning ? { warning } : {}) }
}

export async function measureDirectory(path, { lstatImpl = lstat, readdirImpl = readdir } = {}) {
  const root = resolve(path)
  let rootInfo
  try {
    rootInfo = await lstatImpl(root)
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, bytes: 0, files: 0 }
    return { exists: false, bytes: 0, files: 0, error: errorMessage(error) }
  }
  if (!rootInfo.isDirectory()) {
    return { exists: true, bytes: rootInfo.size ?? 0, files: rootInfo.isFile() ? 1 : 0 }
  }

  let bytes = 0
  let files = 0
  let directories = 0
  let unreadable = 0
  let firstError = ''
  const stack = [root]
  while (stack.length > 0) {
    const current = stack.pop()
    let entries
    try {
      entries = await readdirImpl(current, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') continue
      unreadable += 1
      if (!firstError) firstError = errorMessage(error)
      continue
    }
    for (const entry of entries) {
      const child = join(current, entry.name)
      if (entry.isDirectory()) {
        directories += 1
        stack.push(child)
        continue
      }
      if (!entry.isFile()) continue
      try {
        const info = await lstatImpl(child)
        if (info.isFile()) {
          bytes += info.size
          files += 1
        }
      } catch (error) {
        if (error?.code === 'ENOENT') continue
        unreadable += 1
        if (!firstError) firstError = errorMessage(error)
      }
    }
  }

  return {
    exists: true,
    bytes,
    files,
    directories,
    ...(unreadable
      ? {
          unreadable,
          error: `Could not read ${unreadable} ${unreadable === 1 ? 'entry' : 'entries'}: ${firstError}`,
        }
      : {}),
  }
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length)
  let nextIndex = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = nextIndex
      nextIndex += 1
      if (index >= items.length) return
      results[index] = await worker(items[index], index)
    }
  })
  await Promise.all(workers)
  return results
}

export class StorageCache {
  constructor({
    root,
    env = process.env,
    home = homedir(),
    platform = process.platform,
    spawnImpl,
    now = Date.now,
    onChange = () => {},
  } = {}) {
    this.root = resolve(root ?? process.cwd())
    this.env = env
    this.home = home
    this.platform = platform
    this.spawnImpl = spawnImpl
    this.now = now
    this.onChange = onChange
    this.state = { state: 'idle' }
    this.pending = null
    this.closed = false
  }

  snapshot() {
    return this.state
  }

  refresh() {
    if (this.pending) return this.pending
    this.state = { ...this.state, state: 'loading' }
    this.onChange()
    this.pending = this.load()
      .catch((error) => {
        if (this.closed) return
        this.state = {
          ...this.state,
          state: 'error',
          checkedAt: new Date(this.now()).toISOString(),
          error: errorMessage(error),
        }
      })
      .finally(() => {
        this.pending = null
        if (!this.closed) this.onChange()
      })
    return this.pending
  }

  async load() {
    const { locations, warning } = await resolveStorageLocations({
      root: this.root,
      env: this.env,
      home: this.home,
      platform: this.platform,
      spawnImpl: this.spawnImpl,
    })
    const measured = await mapWithConcurrency(
      locations,
      LOCATION_CONCURRENCY,
      async (location) => ({
        ...location,
        ...(await measureDirectory(location.path)),
      })
    )
    if (this.closed) return
    const totalBytes = measured.reduce(
      (sum, location) => sum + (Number.isFinite(location.bytes) ? location.bytes : 0),
      0
    )
    const totalFiles = measured.reduce(
      (sum, location) => sum + (Number.isFinite(location.files) ? location.files : 0),
      0
    )
    this.state = {
      state: 'ready',
      checkedAt: new Date(this.now()).toISOString(),
      totalBytes,
      totalFiles,
      locations: measured,
      ...(warning ? { warning } : {}),
    }
  }

  shutdown() {
    this.closed = true
  }
}
