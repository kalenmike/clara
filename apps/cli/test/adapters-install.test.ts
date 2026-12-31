import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DockerResult, DockerRunner } from '../src/adapters/container.ts'
import { ChecksumError } from '@clara/adapter-artifact'
import {
  defaultRegistryConfig,
  writeRegistryConfig,
  type RegistryCandidate,
  type RegistryQuery,
  type RegistryResolution,
  type RegistryResolveOptions,
  type RegistrySet,
} from '@clara/registry'
import {
  adapterBinaryPath,
  adapterCommand,
  installAdapter,
  removeAdapter,
  upgradeAdapter,
  type BinaryRunner,
  type ExtractRunner,
  type InstallDeps,
} from '../src/adapters/install.ts'
import {
  readAdapterState,
  saveAdapterRecord,
  type AdapterInstallRecord,
} from '../src/adapters/state.ts'
import { resolvePaths, type ClaraPaths } from '../src/paths.ts'

const SHA = 'a'.repeat(64)

type ServerState = {
  version: string
  archive: Buffer
  archiveFailures: number
  shaOverride?: string
  hits: Map<string, number>
}

type Fixture = {
  base: string
  state: ServerState
  close: () => Promise<void>
}

const fixtures: Fixture[] = []
const roots: string[] = []

async function registryServer(archive = Buffer.from('adapter bytes')): Promise<Fixture> {
  const state: ServerState = { version: '1.2.3', archive, archiveFailures: 0, hits: new Map() }
  let base = ''
  const server = createServer((request, response) => {
    const path = request.url ?? ''
    state.hits.set(path, (state.hits.get(path) ?? 0) + 1)
    if (path === '/opencode/manifest.json') {
      response.setHeader('content-type', 'application/json')
      response.end(
        JSON.stringify({
          schemaVersion: 1,
          harness: 'opencode',
          version: state.version,
          install: 'install.sh',
          installSha256: SHA,
          artifacts: {
            'linux-x64': {
              url: `${base}/opencode/adapter.tar.gz`,
              sha256: state.shaOverride ?? createHash('sha256').update(state.archive).digest('hex'),
              size: state.archive.length,
            },
          },
        })
      )
      return
    }
    if (path === '/opencode/adapter.tar.gz') {
      if (state.archiveFailures > 0) {
        state.archiveFailures -= 1
        response.statusCode = 500
        response.end('transient')
        return
      }
      response.setHeader('content-type', 'application/gzip')
      response.end(state.archive)
      return
    }
    response.statusCode = 404
    response.end('missing')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const fixture: Fixture = {
    base,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
  fixtures.push(fixture)
  return fixture
}

function tempPaths(): ClaraPaths {
  const root = mkdtempSync(join(tmpdir(), 'clara-adapter-install-'))
  roots.push(root)
  return resolvePaths({
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
  })
}

function localAdapterPackage(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-adapter-local-'))
  roots.push(root)
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: '@clara/adapter-opencode', version: '0.1.0' })
  )
  mkdirSync(join(root, 'dist'), { recursive: true })
  writeFileSync(join(root, 'dist', 'index.js'), '#!/usr/bin/env node\n')
  return root
}

type Calls = Array<{ command: string; args: string[] }>

function deps(
  fixture: Fixture,
  paths: ClaraPaths,
  options: {
    calls?: Calls
    result?: (args: readonly string[]) => { code: number; stderr: string }
    extract?: ExtractRunner
    progress?: (received: number, total: number | undefined) => void
    docker?: DockerRunner
  } = {}
): InstallDeps {
  const calls = options.calls ?? []
  const extract: ExtractRunner =
    options.extract ??
    (({ dest }) => {
      writeFileSync(join(dest, 'clara-adapter-opencode'), '#!/bin/sh\nexit 0\n')
    })
  const runBinary: BinaryRunner = async (command, args) => {
    calls.push({ command, args: [...args] })
    if (options.result) return options.result(args)
    if (args.includes('--help')) {
      return { code: 0, stderr: '', stdout: 'Install options:\n  --reuse-pairing\n' }
    }
    return { code: 0, stderr: '' }
  }
  return {
    registry: fakeRegistry(fixture),
    paths,
    now: () => Date.parse('2026-02-03T04:05:06.000Z'),
    runBinary,
    extract,
    ...(options.progress ? { onProgress: options.progress } : {}),
    ...(options.docker ? { docker: options.docker } : {}),
  }
}

type FakeRegistryOptions = {
  sourceIds?: string[]
  disabled?: string[]
  winner?: { source: string; sourceUrl: string }
  queries?: Array<{ input: string | RegistryQuery; options: RegistryResolveOptions }>
}

/** A RegistrySet stand-in that serves one adapter from the loopback fixture. */
function fakeRegistry(fixture: Fixture, options: FakeRegistryOptions = {}): RegistrySet {
  const sourceIds = options.sourceIds ?? ['official']
  const disabled = options.disabled ?? []
  return {
    sourceIds,
    disabledSourceIds: disabled,
    resolve: async (input, resolveOptions = {}) => {
      options.queries?.push({ input, options: resolveOptions })
      const version = resolveOptions.version
      if (version && version !== fixture.state.version) return emptyResolution()
      const artifact = {
        url: `${fixture.base}/opencode/adapter.tar.gz`,
        sha256: fixture.state.shaOverride ?? sha256(fixture.state.archive),
        size: fixture.state.archive.length,
      }
      const queried = typeof input === 'string' ? undefined : input
      const source = queried?.registry ?? options.winner?.source ?? 'official'
      const sourceUrl =
        options.winner && source === options.winner.source ? options.winner.sourceUrl : fixture.base
      const candidate: RegistryCandidate = {
        source,
        provider: 'clara',
        section: 'adapters',
        product: 'opencode',
        version: fixture.state.version,
        priority: 100,
        trusted: true,
        signed: true,
        stale: false,
        fromCache: false,
        sourceUrl,
        package: {
          schemaVersion: 1,
          section: 'adapters',
          provider: 'clara',
          product: 'opencode',
          name: 'OpenCode adapter',
          latest: fixture.state.version,
          versions: {},
        },
        manifest: {
          schemaVersion: 1,
          section: 'adapters',
          provider: 'clara',
          product: 'opencode',
          version: fixture.state.version,
          artifacts: { 'linux-x64': artifact },
        },
        manifestUrl: `${fixture.base}/v1/providers/clara/adapters/opencode/${fixture.state.version}.json`,
        artifacts: { 'linux-x64': artifact },
        artifact,
        target: resolveOptions.target ?? 'linux-x64',
        themes: [],
        plugins: [],
        matchedPlugins: [],
        selected: true,
      }
      return resolution(candidate)
    },
    fetchArtifact: async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (fixture.state.archiveFailures > 0) {
          fixture.state.archiveFailures -= 1
          continue
        }
        fixture.state.hits.set(
          '/opencode/adapter.tar.gz',
          (fixture.state.hits.get('/opencode/adapter.tar.gz') ?? 0) + 1
        )
        const bytes = fixture.state.archive
        const actual = sha256(bytes)
        const expected = fixture.state.shaOverride ?? actual
        if (actual !== expected) throw new ChecksumError(expected, actual)
        return {
          bytes,
          url: `${fixture.base}/opencode/adapter.tar.gz`,
          fromCache: false,
          stale: false,
        }
      }
      throw new Error('The adapter download answered 500.')
    },
  } as unknown as RegistrySet
}

function emptyResolution(): RegistryResolution {
  return {
    query: { provider: 'clara', section: 'adapters', product: 'opencode' },
    queryText: 'clara/adapters/opencode',
    ambiguous: false,
    coordinates: ['clara/adapters/opencode'],
    candidate: undefined,
    selected: undefined,
    candidates: [],
    shadowed: [],
    ignored: [],
    sources: ['official'],
  }
}

function resolution(candidate: RegistryCandidate): RegistryResolution {
  return {
    query: { provider: 'clara', section: 'adapters', product: 'opencode' },
    queryText: 'clara/adapters/opencode',
    ambiguous: false,
    coordinates: ['clara/adapters/opencode'],
    candidate,
    selected: candidate,
    candidates: [candidate],
    shadowed: [],
    ignored: [],
    sources: ['official'],
  }
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function writeKeepVersionsConfig(paths: ClaraPaths, keepVersions: number): void {
  writeRegistryConfig(
    { ...defaultRegistryConfig(), install: { keepVersions } },
    { path: join(paths.configDir, 'config.json') }
  )
}

function adapterVersionEntries(paths: ClaraPaths, kind = 'opencode'): string[] {
  return readdirSync(join(paths.dataDir, 'adapters', kind)).sort()
}

type ContainerOptions = {
  running?: boolean
  status?: string
  configPresent?: boolean
  calls?: Calls
}

/** A Docker stand-in that describes one adapter container. */
function containerDocker(options: ContainerOptions = {}): DockerRunner {
  const running = options.running ?? true
  const status =
    options.status ??
    ['adapter:  opencode 0.1.0-dev+abc', 'config:   /config/config.json'].join('\n')
  const calls = options.calls
  const result = (value: Partial<DockerResult> = {}): DockerResult => ({
    code: 0,
    stdout: '',
    stderr: '',
    ...value,
  })
  return (args) => {
    calls?.push({ command: 'docker', args: [...args] })
    if (args[0] === 'inspect' && args[1] === '-f') return result({ stdout: `${running}\n` })
    if (args[0] === 'inspect') {
      return result({
        stdout: JSON.stringify([
          {
            State: { Running: running },
            Config: {
              Entrypoint: ['node', '/app/dist/index.js'],
              Env: ['CLARA_ADAPTER_CONFIG_DIR=/config', 'CLARA_ADAPTER_DATA_DIR=/data'],
              Labels: {
                'com.docker.compose.project': 'clara-adapter-opencode',
                'com.docker.compose.service': 'adapter',
                'com.docker.compose.project.config_files':
                  '/repo/infra/docker/adapter-opencode.compose.yml',
              },
            },
          },
        ]),
      })
    }
    if (args[0] === 'exec' && args.includes('status')) return result({ stdout: status })
    if (args[0] === 'cp') return result({ code: options.configPresent === false ? 1 : 0 })
    return result()
  }
}

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.close()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('adapter command', () => {
  it('runs a staged entry with the current Node binary', () => {
    const staged: AdapterInstallRecord = {
      kind: 'opencode',
      version: '0.1.0-dev+local',
      platform: 'linux-x64',
      path: '/data/adapters/opencode/0.1.0-dev+local',
      entry: 'index.js',
      node: '/opt/node/bin/node',
      installedAt: '2026-01-01T00:00:00.000Z',
    }
    expect(adapterCommand(staged)).toEqual({
      command: '/opt/node/bin/node',
      args: [join(staged.path, 'index.js')],
    })
  })
})

describe('adapter install', () => {
  it('downloads, verifies, extracts, records, pairs, and starts', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const calls: Calls = []
    const progress: number[] = []
    const record = await installAdapter(
      { kind: 'opencode', target: 'linux-x64', pairCode: 'clara-pair-abc' },
      deps(fixture, paths, { calls, progress: (received) => progress.push(received) })
    )

    expect(record.version).toBe('1.2.3')
    expect(record.platform).toBe('linux-x64')
    expect(record.path).toBe(join(paths.dataDir, 'adapters', 'opencode', '1.2.3'))
    expect(record.pairedAt).toBe('2026-02-03T04:05:06.000Z')
    expect(record.lastError).toBeUndefined()
    expect(statSync(record.path).mode & 0o777).toBe(0o700)
    expect(existsSync(adapterBinaryPath(record))).toBe(true)
    expect(progress.at(-1)).toBe(fixture.state.archive.length)

    expect(calls).toEqual([
      {
        command: adapterBinaryPath(record),
        args: ['install', '--pair', 'clara-pair-abc'],
      },
      { command: adapterBinaryPath(record), args: ['start'] },
    ])
    expect(readAdapterState(paths).adapters.opencode).toEqual(record)
  })

  it('prunes older adapter versions while keeping runtime data beside them', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const adaptersDir = join(paths.dataDir, 'adapters', 'opencode')
    for (const dir of [
      '0.1.0',
      '0.2.0',
      '0.3.0',
      '0.4.0',
      '0.5.0',
      'prompts',
      'modes',
      'telemetry',
    ]) {
      mkdirSync(join(adaptersDir, dir), { recursive: true })
    }
    writeFileSync(join(adaptersDir, 'state.json'), '{}')

    const record = await installAdapter(
      { kind: 'opencode', target: 'linux-x64', start: false },
      deps(fixture, paths)
    )

    expect(record.version).toBe('1.2.3')
    expect(adapterVersionEntries(paths)).toEqual(
      ['0.4.0', '0.5.0', '1.2.3', 'modes', 'prompts', 'state.json', 'telemetry'].sort()
    )
    expect(existsSync(record.path)).toBe(true)
  })

  it('honors install.keepVersions for adapter retention', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    writeKeepVersionsConfig(paths, 2)
    const adaptersDir = join(paths.dataDir, 'adapters', 'opencode')
    for (const dir of ['0.1.0', '0.2.0', '0.3.0', '0.4.0', 'prompts']) {
      mkdirSync(join(adaptersDir, dir), { recursive: true })
    }

    await installAdapter(
      { kind: 'opencode', target: 'linux-x64', start: false },
      deps(fixture, paths)
    )

    expect(adapterVersionEntries(paths)).toEqual(['0.4.0', '1.2.3', 'prompts'])
  })

  it('prunes build-metadata local versions after staging', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const packageDir = localAdapterPackage()
    const adaptersDir = join(paths.dataDir, 'adapters', 'opencode')
    for (const dir of ['0.1.0-dev+aaa', '0.1.0-dev+bbb', '0.1.0-dev+ccc', 'prompts']) {
      mkdirSync(join(adaptersDir, dir), { recursive: true })
    }

    const record = await installAdapter(
      {
        kind: 'opencode',
        target: 'linux-x64',
        version: '0.1.0-dev+local',
        from: packageDir,
        start: false,
      },
      deps(fixture, paths)
    )

    expect(record.version).toBe('0.1.0-dev+local')
    expect(adapterVersionEntries(paths)).toEqual(
      ['0.1.0-dev+bbb', '0.1.0-dev+ccc', '0.1.0-dev+local', 'prompts'].sort()
    )
    expect(existsSync(record.path)).toBe(true)
  })

  it('does not prune versions when pairing fails', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const adaptersDir = join(paths.dataDir, 'adapters', 'opencode')
    for (const dir of ['0.1.0', '0.2.0', '0.3.0', '0.4.0']) {
      mkdirSync(join(adaptersDir, dir), { recursive: true })
    }

    await expect(
      installAdapter(
        { kind: 'opencode', target: 'linux-x64', pairCode: 'bad-code' },
        deps(fixture, paths, {
          result: () => ({ code: 3, stderr: 'the pairing code expired' }),
        })
      )
    ).rejects.toThrow('pairing code expired')

    expect(adapterVersionEntries(paths)).toEqual(['0.1.0', '0.2.0', '0.3.0', '0.4.0', '1.2.3'])
  })

  it('stages a local build and runs it with Node', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const calls: Calls = []
    const packageDir = mkdtempSync(join(tmpdir(), 'clara-adapter-local-'))
    roots.push(packageDir)
    writeFileSync(
      join(packageDir, 'package.json'),
      JSON.stringify({ name: '@clara/adapter-opencode', version: '0.1.0' })
    )
    const dist = join(packageDir, 'dist')
    mkdirSync(join(dist, 'plugin'), { recursive: true })
    writeFileSync(join(dist, 'index.js'), '#!/usr/bin/env node\n')
    writeFileSync(join(dist, 'plugin', 'index.js'), 'export {}\n')

    const record = await installAdapter(
      {
        kind: 'opencode',
        target: 'linux-x64',
        version: '0.1.0-dev+local',
        pairCode: 'clara-pair-local',
        from: packageDir,
        installArgs: ['--no-runner'],
      },
      deps(fixture, paths, { calls })
    )

    expect(record.entry).toBe('index.js')
    expect(record.version).toBe('0.1.0-dev+local')
    expect(record.path).toBe(join(paths.dataDir, 'adapters', 'opencode', '0.1.0-dev+local'))
    expect(record.installArgs).toEqual(['--no-runner'])
    expect(existsSync(join(record.path, 'plugin', 'index.js'))).toBe(true)
    expect(calls).toEqual([
      {
        command: process.execPath,
        args: [
          join(record.path, 'index.js'),
          'install',
          '--pair',
          'clara-pair-local',
          '--no-runner',
        ],
      },
      { command: process.execPath, args: [join(record.path, 'index.js'), 'start'] },
    ])
  })

  it('rejects a local package for another adapter kind', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const packageDir = mkdtempSync(join(tmpdir(), 'clara-adapter-local-'))
    roots.push(packageDir)
    writeFileSync(
      join(packageDir, 'package.json'),
      JSON.stringify({ name: '@clara/adapter-claude', version: '0.1.0' })
    )
    mkdirSync(join(packageDir, 'dist'), { recursive: true })
    writeFileSync(join(packageDir, 'dist', 'index.js'), '#!/usr/bin/env node\n')

    await expect(
      installAdapter(
        { kind: 'opencode', target: 'linux-x64', from: packageDir },
        deps(fixture, paths)
      )
    ).rejects.toThrow('not @clara/adapter-opencode')
  })

  it('reuses an installed version without downloading it again', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const first = await installAdapter(
      { kind: 'opencode', target: 'linux-x64' },
      deps(fixture, paths)
    )
    const calls: Calls = []
    const second = await installAdapter(
      { kind: 'opencode', target: 'linux-x64', start: false },
      deps(fixture, paths, { calls })
    )

    expect(second.installedAt).toBe(first.installedAt)
    expect(fixture.state.hits.get('/opencode/adapter.tar.gz')).toBe(1)
    expect(calls).toEqual([])
  })

  it('aborts on a checksum mismatch without extracting', async () => {
    const fixture = await registryServer(Buffer.from('different bytes'))
    fixture.state.shaOverride = 'b'.repeat(64)
    const paths = tempPaths()
    let extracted = false
    await expect(
      installAdapter(
        { kind: 'opencode', target: 'linux-x64' },
        deps(fixture, paths, {
          extract: () => {
            extracted = true
          },
        })
      )
    ).rejects.toBeInstanceOf(ChecksumError)
    expect(extracted).toBe(false)
    expect(readAdapterState(paths).adapters.opencode).toBeUndefined()
  })

  it('retries one transient download failure', async () => {
    const fixture = await registryServer()
    fixture.state.archiveFailures = 1
    const paths = tempPaths()
    const record = await installAdapter(
      { kind: 'opencode', target: 'linux-x64', start: false },
      deps(fixture, paths)
    )
    expect(record.version).toBe('1.2.3')
    expect(fixture.state.hits.get('/opencode/adapter.tar.gz')).toBe(1)
  })

  it('captures a pairing failure in the record', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    await expect(
      installAdapter(
        { kind: 'opencode', target: 'linux-x64', pairCode: 'bad-code' },
        deps(fixture, paths, {
          result: () => ({ code: 3, stderr: 'the pairing code expired' }),
        })
      )
    ).rejects.toThrow('pairing code expired')
    const saved = readAdapterState(paths).adapters.opencode
    expect(saved?.lastError).toBe('the pairing code expired')
    expect(saved?.pairedAt).toBeUndefined()
  })

  it('can install without starting', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const calls: Calls = []
    await installAdapter(
      { kind: 'opencode', target: 'linux-x64', start: false },
      deps(fixture, paths, { calls })
    )
    expect(calls).toEqual([])
  })

  it('upgrades to the published version when it changes', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    await installAdapter({ kind: 'opencode', target: 'linux-x64' }, deps(fixture, paths))

    fixture.state.version = '2.0.0'
    const report = await upgradeAdapter('opencode', deps(fixture, paths), {
      target: 'linux-x64',
      start: false,
    })
    expect(report).toEqual({ kind: 'opencode', from: '1.2.3', to: '2.0.0', changed: true })
    expect(readAdapterState(paths).adapters.opencode?.version).toBe('2.0.0')
  })

  it('collects adapter warnings and a failed start instead of printing them', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    await installAdapter({ kind: 'opencode', target: 'linux-x64' }, deps(fixture, paths))

    fixture.state.version = '2.0.0'
    const report = await upgradeAdapter(
      'opencode',
      deps(fixture, paths, {
        result: (args) => {
          if (args.includes('--help')) return { code: 0, stderr: '' }
          if (args.includes('install')) {
            return {
              code: 0,
              stderr: '\u001b[33m!\u001b[39m The harness is not signed in\nother noise\n',
            }
          }
          return args.includes('start')
            ? { code: 1, stderr: 'port in use' }
            : { code: 0, stderr: '' }
        },
      }),
      { target: 'linux-x64' }
    )
    expect(report).toEqual({
      kind: 'opencode',
      from: '1.2.3',
      to: '2.0.0',
      changed: true,
      warnings: ['The harness is not signed in'],
      startError: 'port in use',
    })
  })

  it.each([
    { name: 'an upgrade hides', upgrade: true },
    { name: 'a first install prints', upgrade: false },
  ])('$name the adapter stderr', async ({ upgrade }) => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const real: InstallDeps = {
      ...deps(fixture, paths, {
        extract: ({ dest }) =>
          writeFileSync(
            join(dest, 'clara-adapter-opencode'),
            '#!/bin/sh\necho "--reuse-pairing"\necho "! not signed in" >&2\n'
          ),
      }),
      captureOutput: true,
    }
    delete real.runBinary
    await installAdapter(
      { kind: 'opencode', target: 'linux-x64', start: false },
      deps(fixture, paths)
    )
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      if (upgrade) {
        const report = await upgradeAdapter('opencode', real, { target: 'linux-x64', start: false })
        expect(report.warnings).toEqual(['not signed in'])
        expect(write).not.toHaveBeenCalled()
      } else {
        await installAdapter(
          { kind: 'opencode', target: 'linux-x64', pairCode: 'code', force: true, start: false },
          real
        )
        expect(write.mock.calls.map(([chunk]) => String(chunk)).join('')).toContain('not signed in')
      }
    } finally {
      write.mockRestore()
    }
  })

  it('reinstalls at the same version without a new pairing', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    await installAdapter({ kind: 'opencode', target: 'linux-x64' }, deps(fixture, paths))
    const calls: Calls = []
    const report = await upgradeAdapter('opencode', deps(fixture, paths, { calls }))
    expect(report).toEqual({
      kind: 'opencode',
      from: '1.2.3',
      to: '1.2.3',
      changed: false,
      reinstalled: true,
    })
    expect(calls.map((call) => call.args)).toEqual([
      ['stop'],
      ['install', '--help'],
      ['install', '--reuse-pairing'],
      ['start'],
    ])
  })

  it('reinstalls a local build with the saved pairing', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const packageDir = mkdtempSync(join(tmpdir(), 'clara-adapter-local-'))
    roots.push(packageDir)
    writeFileSync(
      join(packageDir, 'package.json'),
      JSON.stringify({ name: '@clara/adapter-opencode', version: '0.1.0' })
    )
    mkdirSync(join(packageDir, 'dist'), { recursive: true })
    writeFileSync(join(packageDir, 'dist', 'index.js'), '#!/usr/bin/env node\n')

    const calls: Calls = []
    const record = await installAdapter(
      {
        kind: 'opencode',
        target: 'linux-x64',
        version: '0.1.0-dev+local',
        from: packageDir,
        reusePairing: true,
        start: false,
      },
      deps(fixture, paths, { calls })
    )

    expect(record.entry).toBe('index.js')
    expect(calls).toEqual([
      {
        command: process.execPath,
        args: [join(record.path, 'index.js'), 'install', '--help'],
      },
      {
        command: process.execPath,
        args: [join(record.path, 'index.js'), 'install', '--reuse-pairing'],
      },
    ])
  })

  it('refuses to reuse a saved pairing an older adapter does not understand', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const packageDir = localAdapterPackage()
    const calls: Calls = []

    await expect(
      installAdapter(
        {
          kind: 'opencode',
          target: 'linux-x64',
          version: '0.1.0-dev+old',
          from: packageDir,
          reusePairing: true,
          start: false,
        },
        deps(fixture, paths, {
          calls,
          result: (args) =>
            args.includes('--help')
              ? { code: 0, stderr: '', stdout: 'Install options:\n  --pair <code>\n' }
              : { code: 0, stderr: '' },
        })
      )
    ).rejects.toThrow(/cannot reinstall from its saved pairing/)

    expect(calls.map((call) => call.args.slice(-2))).toEqual([['install', '--help']])
    expect(readAdapterState(paths).adapters.opencode).toBeUndefined()
  })

  it('proceeds when the reuse probe cannot run', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const packageDir = localAdapterPackage()
    const calls: Calls = []

    const record = await installAdapter(
      {
        kind: 'opencode',
        target: 'linux-x64',
        version: '0.1.0-dev+local',
        from: packageDir,
        reusePairing: true,
        start: false,
      },
      deps(fixture, paths, {
        calls,
        result: (args) =>
          args.includes('--help') ? { code: 2, stderr: 'probe failed' } : { code: 0, stderr: '' },
      })
    )

    expect(record.entry).toBe('index.js')
    expect(calls.at(-1)?.args).toEqual([
      join(record.path, 'index.js'),
      'install',
      '--reuse-pairing',
    ])
  })

  it('stops and uninstalls an adapter before deleting its files', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const record = await installAdapter(
      { kind: 'opencode', target: 'linux-x64' },
      deps(fixture, paths)
    )
    const calls: Calls = []
    const actions = await removeAdapter('opencode', deps(fixture, paths, { calls }), {
      purge: true,
    })

    expect(calls.map((call) => call.args)).toEqual([['stop'], ['uninstall', '--purge']])
    expect(actions).toContain(`remove ${record.path}`)
    expect(readAdapterState(paths).adapters.opencode).toBeUndefined()
    expect(existsSync(join(paths.dataDir, 'adapters', 'opencode'))).toBe(false)
  })
})

describe('adapter container install', () => {
  it('adopts a paired container without a host install path', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const calls: Calls = []
    const record = await installAdapter(
      { kind: 'opencode', container: 'clara-adapter-opencode', start: false },
      deps(fixture, paths, { docker: containerDocker({ calls }) })
    )

    expect(record.path).toBeUndefined()
    expect(record.version).toBe('0.1.0-dev+abc')
    expect(record.platform).toBe('linux-x64')
    expect(record.pairedAt).toBe('2026-02-03T04:05:06.000Z')
    expect(record.container).toEqual({
      name: 'clara-adapter-opencode',
      entry: ['node', '/app/dist/index.js'],
      configDir: '/config',
      dataDir: '/data',
      compose: {
        project: 'clara-adapter-opencode',
        service: 'adapter',
        file: '/repo/infra/docker/adapter-opencode.compose.yml',
      },
    })
    expect(readAdapterState(paths).adapters.opencode).toEqual(record)
    expect(calls.map((call) => call.args)).toEqual([
      ['inspect', 'clara-adapter-opencode'],
      ['exec', 'clara-adapter-opencode', 'node', '/app/dist/index.js', 'status'],
    ])
  })

  it('runs the container installer and records the pairing', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const calls: Calls = []
    const record = await installAdapter(
      {
        kind: 'opencode',
        container: 'clara-adapter-opencode',
        pairCode: 'clara-pair-abc',
        start: false,
      },
      deps(fixture, paths, { docker: containerDocker({ calls }) })
    )

    expect(record.pairedAt).toBe('2026-02-03T04:05:06.000Z')
    expect(calls.map((call) => call.args)).toContainEqual([
      'exec',
      'clara-adapter-opencode',
      'node',
      '/app/dist/index.js',
      'install',
      '--pair',
      'clara-pair-abc',
    ])
  })

  it('refuses to pair into a stopped container', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    await expect(
      installAdapter(
        {
          kind: 'opencode',
          container: 'clara-adapter-opencode',
          pairCode: 'clara-pair-abc',
          start: false,
        },
        deps(fixture, paths, { docker: containerDocker({ running: false }) })
      )
    ).rejects.toThrow('is stopped')
    expect(readAdapterState(paths).adapters.opencode).toBeUndefined()
  })

  it('refuses to adopt a container that is not paired', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const docker = containerDocker({
      status: 'adapter:  opencode 0.1.0-dev+abc\nconfig:   missing',
    })

    await expect(
      installAdapter(
        { kind: 'opencode', container: 'clara-adapter-opencode', start: false },
        deps(fixture, paths, { docker })
      )
    ).rejects.toThrow('is not paired')
    expect(readAdapterState(paths).adapters.opencode).toBeUndefined()
  })

  it('stops the container and forgets the record without deleting its data', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    await installAdapter(
      { kind: 'opencode', container: 'clara-adapter-opencode', start: false },
      deps(fixture, paths, { docker: containerDocker() })
    )
    const calls: Calls = []
    const actions = await removeAdapter(
      'opencode',
      deps(fixture, paths, {
        docker: containerDocker({ calls }),
      })
    )

    expect(actions).toEqual([
      'stop the adapter container',
      'remove the adapter install record',
      'the container clara-adapter-opencode (compose service adapter) and its volumes were left in place',
    ])
    expect(calls.map((call) => call.args)).toContainEqual(['stop', 'clara-adapter-opencode'])
    expect(readAdapterState(paths).adapters.opencode).toBeUndefined()
  })

  it('refuses to upgrade a container adapter', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    await installAdapter(
      { kind: 'opencode', container: 'clara-adapter-opencode', start: false },
      deps(fixture, paths, { docker: containerDocker() })
    )

    await expect(upgradeAdapter('opencode', deps(fixture, paths))).rejects.toThrow(
      'Rebuild and recreate the container'
    )
  })
})

describe('adapter state guard', () => {
  it('refuses to upgrade or remove an adapter that is not installed', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    await expect(upgradeAdapter('pi', deps(fixture, paths))).rejects.toThrow('not installed')
    await expect(removeAdapter('pi', deps(fixture, paths))).rejects.toThrow('not installed')
  })

  it('uses the winning registry candidate including a trusted dev source', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    await installAdapter(
      { kind: 'opencode', target: 'linux-x64', start: false },
      deps(fixture, paths)
    )
    const queries: NonNullable<FakeRegistryOptions['queries']> = []
    fixture.state.version = '2.0.0'
    const report = await upgradeAdapter(
      'opencode',
      {
        ...deps(fixture, paths),
        registry: fakeRegistry(fixture, {
          sourceIds: ['official', 'dev'],
          winner: { source: 'dev', sourceUrl: 'https://dev.test/v1' },
          queries,
        }),
      },
      { target: 'linux-x64', start: false }
    )

    expect(report).toEqual({ kind: 'opencode', from: '1.2.3', to: '2.0.0', changed: true })
    const record = readAdapterState(paths).adapters.opencode
    expect(record?.version).toBe('2.0.0')
    expect(record?.registryId).toBe('dev')
    expect(record?.registryUrl).toBe('https://dev.test/v1')
    expect(queries[0]?.input).toEqual(
      expect.objectContaining({ provider: 'clara', section: 'adapters', product: 'opencode' })
    )
    expect(queries[0]?.input).not.toHaveProperty('registry')
  })

  it('switches to an explicit source when asked', async () => {
    const fixture = await registryServer()
    const paths = tempPaths()
    const record = await installAdapter(
      { kind: 'opencode', target: 'linux-x64', start: false },
      deps(fixture, paths)
    )
    saveAdapterRecord({ ...record, registryId: 'dev', registryUrl: 'https://dev.test/v1' }, paths)
    const queries: NonNullable<FakeRegistryOptions['queries']> = []
    const report = await upgradeAdapter(
      'opencode',
      {
        ...deps(fixture, paths),
        registry: fakeRegistry(fixture, {
          winner: { source: 'dev', sourceUrl: 'https://dev.test/v1' },
          queries,
        }),
      },
      { registryId: 'official', start: false }
    )
    expect(report).toEqual({
      kind: 'opencode',
      from: '1.2.3',
      to: '1.2.3',
      changed: false,
      reinstalled: true,
    })
    expect(queries[0]?.input).toEqual(
      expect.objectContaining({ registry: 'official', product: 'opencode' })
    )
    expect(readAdapterState(paths).adapters.opencode?.registryId).toBe('official')
    expect(readAdapterState(paths).adapters.opencode?.registryUrl).toBe(fixture.base)
  })
})
