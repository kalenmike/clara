import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ReleaseCache, collectState, extractJson } from '../src/state.mjs'
import { fakeSpawn } from './helpers.mjs'

const tempDirs = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function fixtureRoot() {
  const root = mkdtempSync(join(tmpdir(), 'clara-dev-state-'))
  tempDirs.push(root)
  for (const path of [
    'apps/cli',
    'apps/desktop',
    'apps/tui',
    'apps/adapters/opencode',
    'apps/adapters/claude',
    'apps/adapters/pi',
    'apps/adapters/antigravity',
    'apps/adapters/codex',
  ]) {
    mkdirSync(join(root, path), { recursive: true })
    writeFileSync(
      join(root, path, 'package.json'),
      JSON.stringify({ version: `${path.length}.0.0` })
    )
  }
  return root
}

const servicesReport = {
  schemaVersion: 1,
  generatedAt: '2026-12-31T08:48:56.886Z',
  services: [
    {
      name: 'hub',
      desired: true,
      observed: 'running',
      state: 'running',
      reachable: true,
      url: 'http://127.0.0.1:8792',
      port: 8792,
      pid: 1990,
      version: '0.1.11',
      actualVersion: '0.1.11',
      expectedVersion: '0.1.11',
      drift: false,
      managed: true,
    },
    { name: 'web', desired: false, state: 'stopped', reachable: false, url: null, port: 8080 },
  ],
}

function stateSpawn({ claraAvailable = true, adaptersFailed = false } = {}) {
  return fakeSpawn(({ command, args }) => {
    if (command === 'git') {
      if (args.includes('--symbolic-full-name')) return { code: 0, stdout: 'origin/main\n' }
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') {
        return { code: 0, stdout: 'task/dev-console\n' }
      }
      if (args[0] === 'rev-parse' && args[1] === '--short') return { code: 0, stdout: 'abc1234\n' }
      if (args[0] === 'log') return { code: 0, stdout: 'feat(web): add button\n' }
      if (args[0] === 'status') return { code: 0, stdout: ' M a.ts\n?? b.ts\n' }
      if (args[0] === 'rev-list') return { code: 0, stdout: '2\t3\n' }
    }
    if (command === 'clara' && !claraAvailable) return { error: 'spawn clara ENOENT' }
    if (command === 'clara') {
      const key = args.join(' ')
      if (key === 'version') return { code: 0, stdout: '0.1.11-dev.1+abc\n' }
      if (key === 'services status --json')
        return { code: 0, stdout: JSON.stringify(servicesReport) }
      if (key === 'interfaces desktop status --json') {
        return {
          code: 0,
          stdout: JSON.stringify({ installed: true, version: '0.2.0', path: '/tmp/desktop' }),
        }
      }
      if (key === 'interfaces tui status --json') {
        return { code: 0, stdout: JSON.stringify({ installed: false }) }
      }
      if (key === 'adapters list --json') {
        if (adaptersFailed) return { code: 1, stderr: 'adapters failed' }
        return {
          code: 0,
          stdout: JSON.stringify({
            schemaVersion: 1,
            adapters: [
              { kind: 'opencode', version: '1.2.3', path: '/tmp/adapters/opencode' },
              { kind: 'container-kind', version: '0.4.0', container: { name: 'clara-k' } },
            ],
          }),
        }
      }
    }
    return { code: 1, stderr: `unexpected command: ${command} ${args.join(' ')}` }
  })
}

describe('state collection', () => {
  it('collects checkout, services, and installed versions from JSON outputs', async () => {
    const root = fixtureRoot()
    const registry = { state: 'stopped', managed: false, serving: false }
    const activity = { active: null, recent: [] }
    const storageSnapshot = {
      state: 'ready',
      totalBytes: 24,
      totalFiles: 4,
      locations: [],
    }
    const state = await collectState({
      root,
      spawnImpl: stateSpawn(),
      now: () => Date.parse('2026-12-31T09:00:00Z'),
      registrySnapshot: Promise.resolve(registry),
      releaseSnapshot: { state: 'ready', artifacts: [{ id: 'cli', label: 'CLI' }] },
      storageSnapshot,
      activity,
    })

    expect(state.generatedAt).toBe('2026-12-31T09:00:00.000Z')
    expect(state.checkout).toMatchObject({
      branch: 'task/dev-console',
      commit: 'abc1234',
      dirty: true,
      upstream: { name: 'origin/main', ahead: 3, behind: 2 },
    })
    expect(state.checkout.files).toEqual([
      { status: 'M', path: 'a.ts' },
      { status: '??', path: 'b.ts' },
    ])
    expect(state.clara).toMatchObject({
      installed: true,
      version: '0.1.11-dev.1+abc',
      services: [
        { name: 'hub', state: 'running', reachable: true, port: 8792 },
        { name: 'web', state: 'stopped', reachable: false },
      ],
    })
    expect(state.versions.local).toHaveLength(8)
    expect(state.versions.installed).toMatchObject([
      { id: 'cli', label: 'CLI', installed: true, version: '0.1.11-dev.1+abc' },
      { id: 'desktop', label: 'Desktop', installed: true, version: '0.2.0', path: '/tmp/desktop' },
      { id: 'tui', label: 'TUI', installed: false },
      {
        id: 'opencode',
        label: 'OpenCode adapter',
        installed: true,
        version: '1.2.3',
        path: '/tmp/adapters/opencode',
      },
      {
        id: 'container-kind',
        label: 'Container-kind adapter',
        installed: true,
        version: '0.4.0',
        path: 'container clara-k',
      },
      { id: 'claude', label: 'Claude Code adapter', installed: false },
      { id: 'pi', label: 'Pi adapter', installed: false },
      { id: 'antigravity', label: 'Antigravity adapter', installed: false },
      { id: 'codex', label: 'Codex adapter', installed: false },
    ])
    expect(state.registry).toBe(registry)
    expect(state.storage).toBe(storageSnapshot)
    expect(state.activity).toBe(activity)
  })

  it('keeps checkout state when clara is not installed', async () => {
    const state = await collectState({
      root: fixtureRoot(),
      spawnImpl: stateSpawn({ claraAvailable: false }),
      registrySnapshot: Promise.resolve(null),
    })
    expect(state.checkout.branch).toBe('task/dev-console')
    expect(state.clara.installed).toBe(false)
    expect(state.clara.services).toEqual([])
    expect(state.clara.error).toMatch(/not available/)
    expect(state.versions.installed[0]).toMatchObject({ id: 'cli', installed: false })
    expect(state.versions.installed[1]).toMatchObject({ id: 'desktop', installed: false })
    expect(state.versions.installed.some((entry) => entry.id === 'opencode')).toBe(false)
  })

  it('reports adapter errors instead of marking adapters uninstalled when listing fails', async () => {
    const state = await collectState({
      root: fixtureRoot(),
      spawnImpl: stateSpawn({ adaptersFailed: true }),
      registrySnapshot: Promise.resolve(null),
    })
    const opencode = state.versions.installed.find((entry) => entry.id === 'opencode')
    expect(opencode).toMatchObject({ label: 'OpenCode adapter' })
    expect(opencode.installed).toBeUndefined()
    expect(opencode.error).toMatch(/adapters failed/)
  })
})

function releaseReport() {
  return {
    schemaVersion: 1,
    generatedAt: '2026-12-31T08:00:00.000Z',
    warnings: ['example warning'],
    artifacts: [
      {
        id: 'cli',
        label: 'CLI',
        localVersion: '1.3.0',
        latest: { tag: 'v1.2.0', version: '1.2.0' },
        changes: { commits: 3, files: ['apps/cli/src/main.ts'] },
        state: 'release-required',
        reason: 'Local is ahead.',
      },
    ],
    registry: { state: 'deploy-required', missing: ['cli'] },
    summary: { upToDate: 0, releaseRequired: 1, notReleased: 0, checkoutBehind: 0, unknown: 0 },
  }
}

describe('ReleaseCache', () => {
  it('caches successful status and trims large artifact details', async () => {
    const spawnImpl = fakeSpawn(({ command, args }) => {
      expect(command).toBe('pnpm')
      expect(args).toEqual(['task', 'release', 'status', '--json'])
      return { code: 0, stdout: JSON.stringify(releaseReport()) }
    })
    let changes = 0
    const cache = new ReleaseCache({ root: fixtureRoot(), spawnImpl, onChange: () => changes++ })
    await cache.refresh()
    const snapshot = cache.snapshot()
    expect(snapshot.state).toBe('ready')
    expect(snapshot.summary.releaseRequired).toBe(1)
    expect(snapshot.registry.state).toBe('deploy-required')
    expect(snapshot.artifacts[0]).not.toHaveProperty('changes')
    expect(snapshot.artifacts[0].latest).toEqual({ tag: 'v1.2.0', version: '1.2.0' })
    expect(changes).toBeGreaterThanOrEqual(2)
  })

  it('reports invalid output without discarding the last successful status', async () => {
    let output = JSON.stringify(releaseReport())
    const spawnImpl = fakeSpawn(() => ({ code: 0, stdout: output }))
    const cache = new ReleaseCache({ root: fixtureRoot(), spawnImpl })
    await cache.refresh()
    output = 'not json'
    await cache.refresh()
    const snapshot = cache.snapshot()
    expect(snapshot.state).toBe('error')
    expect(snapshot.error).toMatch(/invalid JSON/)
    expect(snapshot.artifacts).toHaveLength(1)
  })
})

describe('extractJson', () => {
  it('finds a JSON object in command output with surrounding text', () => {
    expect(extractJson('warning\n{"a":1}\n')).toEqual({ a: 1 })
    expect(extractJson('nope')).toBeNull()
    expect(extractJson('{broken')).toBeNull()
  })
})
