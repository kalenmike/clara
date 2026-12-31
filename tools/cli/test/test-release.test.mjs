import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { bumpVersion, compareVersions } from '../src/lib/release-version.mjs'
import { DEFAULT_REGISTRY_URL } from '../src/lib/release-status.mjs'
import {
  CLI_README,
  REGISTRY_MANIFEST_PATHS,
  REGISTRY_VERSION_PATTERN,
  TEST_RELEASE_CHANNELS,
  TEST_RELEASE_DEFAULT_HOST,
  TEST_RELEASE_DEFAULT_PORT,
  TEST_RELEASE_LIVE_TIMEOUT_MS,
  TEST_RELEASE_PROBE_TIMEOUT_MS,
  TEST_RELEASE_TARGETS,
  bunTargetFor,
  createDevStoreArgs,
  createServeArgs,
  createTestReleasePlan,
  createTestStoreInput,
  deriveTestVersion,
  devStorePaths,
  desktopSupportForTarget,
  detectHostTarget,
  detectMusl,
  expandTestChannels,
  fetchLiveChannelVersions,
  hostTarget,
  normalizeTestChannels,
  parseConfiguredDevSource,
  parseTestReleaseArgs,
  probeDevRegistry,
  pruneTestReleaseStages,
  registryConfigPathForEnv,
  renderTestReleaseSummary,
  resolveConfiguredDevSource,
  resolveOfficialPublicKey,
  resolveTestChannelVersions,
  resolveTestVersion,
  resolveTestVersions,
  selectDesktopBuildMode,
  selectDesktopInstaller,
  selectStableLiveVersion,
  selectTestTargetsForHost,
  stageDirectory,
  stableCoreVersion,
  stablePublishedVersion,
  testVersionBaseline,
} from '../src/lib/test-release.mjs'

const NOW = 1_797_690_600_123
const ROOT = '/repo'
const STAGE = '/repo/dist/test-release/1797690600123-42'
const PUBLISHED_AT = '2026-01-01T00:00:00.000Z'
const VERSIONS = {
  cli: '0.1.1-dev.1797690600123+abc1234',
  desktop: '0.2.1-dev.1797690600123+abc1234',
  tui: '0.3.1-dev.1797690600123+abc1234',
  opencode: '1.1.0-dev.1797690600123+abc1234',
  claude: '2.1.0-dev.1797690600123+abc1234',
  pi: '3.1.0-dev.1797690600123+abc1234',
  antigravity: '4.1.0-dev.1797690600123+abc1234',
  codex: '0.1.1-dev.1797690600123+abc1234',
}

function manifestResponse(versions) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ versions: Object.fromEntries(versions.map((version) => [version, {}])) }),
  }
}

function spawnSteps(plan) {
  return plan.steps.filter((step) => step.type === 'spawn')
}

it('parses defaults to all channels and no host or port flags', () => {
  const parsed = parseTestReleaseArgs([])
  expect(parsed.channels).toEqual(['cli', 'desktop', 'tui', 'adapters'])
  expect(parsed.targets).toEqual([
    'cli',
    'desktop',
    'tui',
    'opencode',
    'claude',
    'pi',
    'antigravity',
    'codex',
  ])
  expect(parsed).not.toHaveProperty('serve')
  expect(parsed.host).toBeUndefined()
  expect(parsed.port).toBeUndefined()
  expect(parsed.explicitDesktop).toBe(false)
  expect(parsed.defaulted).toBe(true)
})

it('parses channels, deduplicates them, and expands adapters', () => {
  expect(parseTestReleaseArgs(['tui', 'cli', 'tui', 'adapters']).channels).toEqual([
    'cli',
    'tui',
    'adapters',
  ])
  expect(parseTestReleaseArgs(['adapters']).targets).toEqual([
    'opencode',
    'claude',
    'pi',
    'antigravity',
    'codex',
  ])
  expect(parseTestReleaseArgs(['tui', 'tui']).channels).toEqual(['tui'])
  expect(parseTestReleaseArgs(['all', 'cli']).channels).toEqual([
    'cli',
    'desktop',
    'tui',
    'adapters',
  ])
  expect(normalizeTestChannels(['adapters', 'adapters'])).toEqual(['adapters'])
  expect(expandTestChannels(['adapters'])).toEqual([
    'opencode',
    'claude',
    'pi',
    'antigravity',
    'codex',
  ])
})

it('rejects unknown channels even when all is present', () => {
  expect(() => parseTestReleaseArgs(['bogus'])).toThrow(/unknown channel "bogus"/)
  expect(() => parseTestReleaseArgs(['all', 'bogus'])).toThrow(/unknown channel "bogus"/)
  expect(() => normalizeTestChannels(['cli', 'nope'])).toThrow(/unknown channel "nope"/)
})

it('parses channels and rejects host, port, serve, and unknown options', () => {
  const parsed = parseTestReleaseArgs(['cli'])
  expect(parsed).toMatchObject({ channels: ['cli'] })
  expect(() => parseTestReleaseArgs(['cli', '--serve'])).toThrow(
    /--serve was moved to `pnpm task registry`/
  )
  expect(() => parseTestReleaseArgs(['--host', '0.0.0.0'])).toThrow(/release test:/)
  expect(() => parseTestReleaseArgs(['--port', '9000'])).toThrow(/release test:/)
  expect(() => parseTestReleaseArgs(['--bogus'])).toThrow(/release test:/)
})

it('resolves the shared registry config path from CLARA_CONFIG_DIR or home', () => {
  expect(registryConfigPathForEnv({ CLARA_CONFIG_DIR: '/tmp/clara-config' }, '/home/dev')).toBe(
    '/tmp/clara-config/config.json'
  )
  expect(registryConfigPathForEnv({}, '/home/dev')).toBe('/home/dev/.config/clara/config.json')
})

it('uses a configured loopback dev source with its existing URL and port', () => {
  const resolved = parseConfiguredDevSource(
    {
      schemaVersion: 1,
      registries: {
        dev: {
          url: 'http://127.0.0.1:8799/v1',
          priority: 1000,
          trusted: true,
          enabled: true,
        },
      },
    },
    '/tmp/config.json'
  )
  expect(resolved).toMatchObject({
    baseUrl: 'http://127.0.0.1:8799/v1',
    bindHost: '127.0.0.1',
    probeHost: '127.0.0.1',
    port: 8799,
    loopback: true,
  })
})

it('uses a configured private-network dev source and binds all interfaces', () => {
  const resolved = parseConfiguredDevSource({
    schemaVersion: 1,
    registries: {
      dev: {
        url: 'http://192.168.1.20:9123/v1',
        priority: 1000,
        trusted: true,
        enabled: true,
      },
    },
  })
  expect(resolved).toMatchObject({
    baseUrl: 'http://192.168.1.20:9123/v1',
    bindHost: '0.0.0.0',
    probeHost: '127.0.0.1',
    port: 9123,
    loopback: false,
  })
})

it('rejects a missing, disabled, wildcard, or HTTPS dev source', () => {
  expect(() => parseConfiguredDevSource({ schemaVersion: 1, registries: {} })).toThrow(
    /registry source named "dev".*Add a registry called "dev"/s
  )
  expect(() =>
    parseConfiguredDevSource({
      schemaVersion: 1,
      registries: {
        dev: {
          url: 'http://127.0.0.1:8799/v1',
          priority: 1000,
          trusted: true,
          enabled: false,
        },
      },
    })
  ).toThrow(/disabled/)
  expect(() =>
    parseConfiguredDevSource({
      schemaVersion: 1,
      registries: {
        dev: {
          url: 'http://0.0.0.0:8799/v1',
          priority: 1000,
          trusted: true,
          enabled: true,
        },
      },
    })
  ).toThrow(/concrete host/)
  expect(() =>
    parseConfiguredDevSource({
      schemaVersion: 1,
      registries: {
        dev: {
          url: 'https://registry.example.test/v1',
          priority: 1000,
          trusted: true,
          enabled: true,
        },
      },
    })
  ).toThrow(/http:\/\/.*plain HTTP/s)
})

it('reports a missing shared registry config with dev-source guidance', () => {
  expect(() =>
    resolveConfiguredDevSource({
      path: '/tmp/missing-clara-config.json',
      readFileImpl: () => {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      },
    })
  ).toThrow(/no registry source named "dev".*clara registry add dev/s)
})

it('keeps canonical test-release constants and deterministic stage directories', () => {
  expect(TEST_RELEASE_CHANNELS).toEqual(['cli', 'desktop', 'tui', 'adapters'])
  expect(TEST_RELEASE_TARGETS).toEqual([
    'cli',
    'desktop',
    'tui',
    'opencode',
    'claude',
    'pi',
    'antigravity',
    'codex',
  ])
  expect(TEST_RELEASE_LIVE_TIMEOUT_MS).toBeLessThanOrEqual(5_000)
  expect(TEST_RELEASE_PROBE_TIMEOUT_MS).toBeLessThanOrEqual(TEST_RELEASE_LIVE_TIMEOUT_MS)
  expect(REGISTRY_MANIFEST_PATHS.cli).toBe('core/clara/index.json')
  expect(REGISTRY_MANIFEST_PATHS.desktop).toBe('providers/clara/interfaces/desktop/index.json')
  expect(REGISTRY_MANIFEST_PATHS.tui).toBe('providers/clara/interfaces/tui/index.json')
  expect(REGISTRY_MANIFEST_PATHS.opencode).toBe('providers/clara/adapters/opencode/index.json')
  expect(stageDirectory('/repo', { now: NOW, pid: 42 })).toBe(
    '/repo/dist/test-release/1797690600123-42'
  )
})

it('detects musl from injected host checks', () => {
  expect(detectMusl({ platform: 'darwin' })).toBe(false)
  expect(
    detectMusl({
      platform: 'linux',
      existsSyncImpl: (path) => path === '/etc/alpine-release',
      spawnSyncImpl: () => ({}),
    })
  ).toBe(true)
  expect(
    detectMusl({
      platform: 'linux',
      existsSyncImpl: () => false,
      spawnSyncImpl: () => ({ stdout: 'ldd (GNU libc) 2.39', stderr: '' }),
      report: {},
    })
  ).toBe(false)
  expect(
    detectMusl({
      platform: 'linux',
      existsSyncImpl: () => false,
      spawnSyncImpl: () => ({ stdout: 'musl libc', stderr: '' }),
    })
  ).toBe(true)
  expect(
    detectMusl({
      platform: 'linux',
      existsSyncImpl: () => false,
      spawnSyncImpl: () => ({}),
      report: { header: {} },
    })
  ).toBe(true)
})

it('detects host targets and Bun target names like the build scripts', () => {
  expect(hostTarget({ platform: 'linux', arch: 'x64' })).toBe('linux-x64')
  expect(hostTarget({ platform: 'linux', arch: 'arm64' })).toBe('linux-arm64')
  expect(hostTarget({ platform: 'linux', arch: 'x64', musl: true })).toBe('linux-x64-musl')
  expect(hostTarget({ platform: 'darwin', arch: 'arm64' })).toBe('darwin-arm64')
  expect(hostTarget({ platform: 'win32', arch: 'x64' })).toBe('win32-x64')
  expect(detectHostTarget({ platform: 'darwin', arch: 'arm64', musl: false })).toBe('darwin-arm64')
  expect(() => hostTarget({ platform: 'freebsd', arch: 'x64' })).toThrow(
    /Unsupported host platform/
  )
  expect(() => hostTarget({ platform: 'linux', arch: 'ia32' })).toThrow(
    /Unsupported host architecture/
  )
  expect(bunTargetFor('win32-x64')).toBe('bun-windows-x64')
  expect(bunTargetFor('linux-x64-musl')).toBe('bun-linux-x64-musl')
  expect(bunTargetFor('darwin-arm64')).toBe('bun-darwin-arm64')
})

it('derives test versions newer than live and older than the next stable patch', () => {
  const version = deriveTestVersion({
    localVersion: '0.1.0',
    liveVersion: '0.2.4',
    now: NOW,
    sha: 'abc1234',
  })
  expect(version).toBe(`0.2.5-dev.${NOW}+abc1234`)
  expect(REGISTRY_VERSION_PATTERN.test(version)).toBe(true)
  expect(compareVersions(version, '0.2.4')).toBe(1)
  expect(compareVersions(version, bumpVersion('0.2.4', 'patch'))).toBe(-1)
  expect(compareVersions(bumpVersion('0.2.4', 'patch'), version)).toBe(1)
})

it('orders later test builds after earlier ones and keeps local as a baseline', () => {
  const first = deriveTestVersion({
    localVersion: '0.1.0',
    liveVersion: '0.2.4',
    now: NOW,
    sha: 'abc1234',
  })
  const second = deriveTestVersion({
    localVersion: '0.1.0',
    liveVersion: '0.2.4',
    now: NOW + 1,
    sha: 'def5678',
  })
  expect(compareVersions(second, first)).toBe(1)
  expect(second).toBe(`0.2.5-dev.${NOW + 1}+def5678`)

  const localAhead = deriveTestVersion({
    localVersion: '0.5.0',
    liveVersion: '0.2.4',
    now: NOW,
  })
  expect(localAhead).toBe(`0.5.1-dev.${NOW}`)
  expect(REGISTRY_VERSION_PATTERN.test(localAhead)).toBe(true)
  expect(localAhead.includes('+')).toBe(false)
})

it('filters prerelease live versions and takes the max stable baseline', () => {
  expect(stableCoreVersion('1.2.3-dev.1+abc')).toBe('1.2.3')
  expect(stablePublishedVersion('1.2.3')).toBe('1.2.3')
  expect(stablePublishedVersion('1.2.3+abc')).toBe('1.2.3')
  expect(stablePublishedVersion('1.2.3-rc.1')).toBeUndefined()
  expect(stablePublishedVersion('nope')).toBeUndefined()
  expect(selectStableLiveVersion(['0.3.0-rc.1', '0.2.4', '0.2.5-dev.1'])).toBe('0.2.4')
  expect(selectStableLiveVersion({ '0.2.4': {}, '0.3.0-rc.1': {} })).toBe('0.2.4')
  expect(testVersionBaseline('0.1.0', '0.2.4')).toBe('0.2.4')
  expect(testVersionBaseline('0.5.0', '0.2.4')).toBe('0.5.0')
  expect(testVersionBaseline('0.1.0', undefined)).toBe('0.1.0')

  const entry = resolveTestVersion({
    id: 'cli',
    localVersion: '0.1.0',
    liveVersion: ['0.2.0', '0.3.0-rc.1'],
    now: NOW,
    sha: 'abc1234',
  })
  expect(entry.liveVersion).toBe('0.2.0')
  expect(entry.version).toBe(`0.2.1-dev.${NOW}+abc1234`)
})

it('fetches live package manifests, filters prereleases, and falls back offline', async () => {
  const manifests = {
    'core/clara/index.json': ['0.2.0', '0.3.0-rc.1'],
    'providers/clara/interfaces/desktop/index.json': ['0.4.0'],
    'providers/clara/interfaces/tui/index.json': ['0.5.0'],
    'providers/clara/adapters/opencode/index.json': ['0.6.0'],
    'providers/clara/adapters/claude/index.json': ['0.7.0'],
    'providers/clara/adapters/pi/index.json': ['0.8.0'],
    'providers/clara/adapters/antigravity/index.json': ['0.9.0'],
    'providers/clara/adapters/codex/index.json': ['0.10.0'],
  }
  const requested = []
  const result = await resolveTestChannelVersions({
    localVersions: {
      cli: '0.1.0',
      desktop: '0.1.0',
      tui: '0.1.0',
      opencode: '0.1.0',
      claude: '0.1.0',
      pi: '0.1.0',
      antigravity: '0.1.0',
      codex: '0.1.0',
    },
    now: NOW,
    sha: 'abc1234',
    fetchImpl: async (url) => {
      requested.push(url)
      const match = Object.keys(manifests).find((path) => url === `${DEFAULT_REGISTRY_URL}/${path}`)
      if (!match) return { ok: false, status: 404 }
      return manifestResponse(manifests[match])
    },
  })
  expect(requested).toHaveLength(8)
  expect(result.warnings).toEqual([])
  expect(result.entries.cli.liveVersion).toBe('0.2.0')
  expect(result.entries.cli.version).toBe(`0.2.1-dev.${NOW}+abc1234`)
  expect(result.entries.desktop.version).toBe(`0.4.1-dev.${NOW}+abc1234`)
  expect(result.entries.tui.version).toBe(`0.5.1-dev.${NOW}+abc1234`)
  expect(result.entries.opencode.version).toBe(`0.6.1-dev.${NOW}+abc1234`)
  expect(result.entries.claude.version).toBe(`0.7.1-dev.${NOW}+abc1234`)
  expect(result.entries.pi.version).toBe(`0.8.1-dev.${NOW}+abc1234`)
  expect(result.entries.antigravity.version).toBe(`0.9.1-dev.${NOW}+abc1234`)
  expect(result.entries.codex.version).toBe(`0.10.1-dev.${NOW}+abc1234`)
  for (const version of Object.values(result.versions)) {
    expect(REGISTRY_VERSION_PATTERN.test(version)).toBe(true)
  }

  const offline = await resolveTestChannelVersions({
    targets: ['cli'],
    localVersions: { cli: '0.1.0' },
    now: NOW,
    sha: 'abc1234',
    fetchImpl: async () => {
      throw new Error('offline')
    },
  })
  expect(offline.entries.cli.liveVersion).toBeUndefined()
  expect(offline.entries.cli.version).toBe(`0.1.1-dev.${NOW}+abc1234`)
  expect(offline.warnings[0]).toMatch(/offline/)
})

it('treats 404 and malformed manifests as missing live versions without failing', async () => {
  const fetched = await fetchLiveChannelVersions({
    targets: ['cli'],
    registryUrl: 'https://registry.test/v1',
    fetchImpl: async () => ({ ok: false, status: 404 }),
  })
  expect(fetched.versions).toEqual({ cli: [] })
  expect(fetched.warnings).toEqual([])

  const malformed = await fetchLiveChannelVersions({
    targets: ['cli'],
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ nope: true }) }),
  })
  expect(malformed.versions.cli).toEqual([])
  expect(malformed.warnings[0]).toMatch(/no versions map/)
})

it('resolves the official public key from env or the registry before falling back', async () => {
  expect(await resolveOfficialPublicKey({ env: { CLARA_RELEASE_PUBLIC_KEY: ' env-key ' } })).toBe(
    'env-key'
  )
  expect(
    await resolveOfficialPublicKey({
      env: {},
      registryUrl: 'https://registry.test/v1',
      fetchImpl: async (url) => {
        expect(url).toBe('https://registry.test/v1/public-key.txt')
        return { ok: true, status: 200, text: async () => ' fetched-key\n' }
      },
    })
  ).toBe('fetched-key')
  expect(
    await resolveOfficialPublicKey({
      env: {},
      fetchImpl: async () => ({ ok: false, status: 404 }),
    })
  ).toBeUndefined()
  expect(
    await resolveOfficialPublicKey({
      env: {},
      fetchImpl: async () => {
        throw new Error('offline')
      },
    })
  ).toBeUndefined()
})

it('uses injected live versions without fetching', () => {
  const result = resolveTestVersions({
    targets: ['cli', 'claude'],
    localVersions: { cli: '0.1.0', claude: '0.2.0' },
    liveVersions: { cli: ['0.3.0', '0.4.0-rc.1'], claude: ['0.1.0'] },
    now: NOW,
  })
  expect(result.versions.cli).toBe(`0.3.1-dev.${NOW}`)
  expect(result.versions.claude).toBe(`0.2.1-dev.${NOW}`)
})

it('plans host-only build commands, versions, artifacts, and the store input', () => {
  const plan = createTestReleasePlan({
    root: ROOT,
    stageDir: STAGE,
    target: 'linux-x64',
    channels: ['all'],
    versions: VERSIONS,
    now: NOW,
    publishedAt: PUBLISHED_AT,
  })
  expect(plan.channels).toEqual(['cli', 'desktop', 'tui', 'adapters'])
  expect(plan.warnings).toEqual([])
  expect(plan.skipped).toEqual([])

  const steps = Object.fromEntries(spawnSteps(plan).map((step) => [step.id, step]))
  expect(steps['cli-build'].args).toEqual([
    join(ROOT, 'apps/cli/scripts/build-binary.mjs'),
    '--target',
    'bun-linux-x64',
    '--outfile',
    join(STAGE, 'core', 'clara'),
  ])
  expect(steps['cli-build'].env).toEqual({ CLARA_VERSION: VERSIONS.cli })
  const keyedPlan = createTestReleasePlan({
    root: ROOT,
    stageDir: STAGE,
    target: 'linux-x64',
    channels: ['cli'],
    versions: VERSIONS,
    now: NOW,
    publishedAt: PUBLISHED_AT,
    officialPublicKey: ' official-key ',
  })
  expect(spawnSteps(keyedPlan).find((step) => step.id === 'cli-build').env).toEqual({
    CLARA_VERSION: VERSIONS.cli,
    CLARA_RELEASE_PUBLIC_KEY: 'official-key',
  })
  expect(steps['cli-package'].args).toEqual([
    '-czf',
    join(STAGE, 'core', 'clara-linux-x64.tar.gz'),
    '-C',
    join(STAGE, 'core'),
    'clara',
    'README.txt',
  ])
  expect(plan.steps.find((step) => step.id === 'cli-readme')).toMatchObject({
    type: 'writeFile',
    path: join(STAGE, 'core', 'README.txt'),
    content: CLI_README,
  })

  expect(steps['tui-build'].args).toEqual([
    join(ROOT, 'apps/tui/scripts/build-binary.mjs'),
    '--target',
    'bun-linux-x64',
    '--outfile',
    join(STAGE, 'tui', 'clara-tui'),
  ])
  expect(steps['tui-build'].env).toEqual({ CLARA_VERSION: VERSIONS.tui })
  expect(plan.steps.find((step) => step.id === 'tui-collect')).toMatchObject({
    type: 'copyFile',
    from: join(STAGE, 'tui', 'clara-tui'),
    to: join(STAGE, 'tui', 'clara-tui-linux-x64'),
  })

  for (const kind of ['opencode', 'claude', 'pi', 'antigravity', 'codex']) {
    expect(steps[`adapter-${kind}-build`].args).toEqual([
      join(ROOT, 'tools/adapters/build.mjs'),
      '--kind',
      kind,
      '--version',
      VERSIONS[kind],
      '--targets',
      'linux-x64',
      '--build',
      join(STAGE, 'adapters'),
    ])
  }

  expect(steps['desktop-build'].args).toEqual([
    join(ROOT, 'apps/desktop/scripts/build-release.mjs'),
    '--version',
    VERSIONS.desktop,
    '--bundles',
    'appimage',
    '--output',
    join(STAGE, 'desktop'),
    '--include-binary',
  ])

  const desktopArtifact = join(STAGE, 'desktop', 'clara-desktop')
  const input = createTestStoreInput(plan, { desktopArtifact })
  expect(Object.keys(input)).toEqual(['core', 'desktop', 'tui', 'adapters'])
  expect(input.core).toEqual({
    version: VERSIONS.cli,
    publishedAt: PUBLISHED_AT,
    artifacts: { 'linux-x64': join(STAGE, 'core', 'clara-linux-x64.tar.gz') },
  })
  expect(input.desktop).toEqual({
    version: VERSIONS.desktop,
    publishedAt: PUBLISHED_AT,
    artifacts: { 'linux-x64': desktopArtifact },
  })
  expect(input.tui).toEqual({
    version: VERSIONS.tui,
    publishedAt: PUBLISHED_AT,
    artifacts: { 'linux-x64': join(STAGE, 'tui', 'clara-tui-linux-x64') },
  })
  for (const kind of ['opencode', 'claude', 'pi', 'antigravity', 'codex']) {
    expect(input.adapters[kind]).toEqual({
      version: VERSIONS[kind],
      publishedAt: PUBLISHED_AT,
      artifacts: {
        'linux-x64': join(
          STAGE,
          'adapters',
          kind,
          `clara-adapter-${kind}-v${VERSIONS[kind]}-linux-x64.tar.gz`
        ),
      },
    })
  }
})

it('plans Windows archives and Darwin desktop bundles for the host target', () => {
  const winPlan = createTestReleasePlan({
    root: ROOT,
    stageDir: STAGE,
    target: 'win32-x64',
    channels: ['cli', 'tui'],
    versions: VERSIONS,
    now: NOW,
    publishedAt: PUBLISHED_AT,
  })
  const winSteps = Object.fromEntries(spawnSteps(winPlan).map((step) => [step.id, step]))
  expect(winSteps['cli-build'].args).toContain('bun-windows-x64')
  expect(winSteps['cli-build'].args).toContain(join(STAGE, 'core', 'clara.exe'))
  expect(winSteps['cli-package'].command).toBe('powershell.exe')
  expect(winSteps['cli-package'].args.join(' ')).toContain('clara-win32-x64.zip')
  expect(winSteps['tui-build'].args).toContain('bun-windows-x64')
  expect(winPlan.steps.find((step) => step.id === 'tui-collect').to).toBe(
    join(STAGE, 'tui', 'clara-tui-win32-x64.exe')
  )
  const winInput = createTestStoreInput(winPlan)
  expect(winInput.core.artifacts['win32-x64']).toBe(join(STAGE, 'core', 'clara-win32-x64.zip'))
  expect(winInput.desktop).toBeUndefined()

  const darwinPlan = createTestReleasePlan({
    root: ROOT,
    stageDir: STAGE,
    target: 'darwin-arm64',
    channels: ['desktop'],
    versions: VERSIONS,
    now: NOW,
    publishedAt: PUBLISHED_AT,
  })
  const desktopStep = spawnSteps(darwinPlan).find((step) => step.id === 'desktop-build')
  expect(desktopStep.args).toContain('app,dmg')
  expect(desktopStep.args).toContain('--output')
})

it('warns and skips desktop for default all on musl, but fails when desktop is explicit', () => {
  const plan = createTestReleasePlan({
    root: ROOT,
    stageDir: STAGE,
    target: 'linux-x64-musl',
    channels: ['all'],
    versions: VERSIONS,
    now: NOW,
    publishedAt: PUBLISHED_AT,
  })
  expect(plan.channels).toEqual(['cli', 'tui', 'adapters'])
  expect(plan.warnings[0]).toMatch(/skipping desktop/)
  expect(plan.steps.some((step) => step.id === 'desktop-build')).toBe(false)
  expect(plan.store.desktop).toBeUndefined()

  expect(() =>
    createTestReleasePlan({
      root: ROOT,
      stageDir: STAGE,
      target: 'linux-x64-musl',
      channels: ['desktop'],
      versions: VERSIONS,
      now: NOW,
      explicitDesktop: true,
    })
  ).toThrow(/Desktop test releases are not supported/)
  expect(() =>
    createTestReleasePlan({
      root: ROOT,
      stageDir: STAGE,
      target: 'linux-x64-musl',
      channels: ['desktop'],
      versions: VERSIONS,
      now: NOW,
    })
  ).toThrow(/Desktop test releases are not supported/)

  const selection = selectTestTargetsForHost({
    channels: ['adapters'],
    target: 'linux-x64-musl',
  })
  expect(selection.targets).toEqual(['opencode', 'claude', 'pi', 'antigravity', 'codex'])
  expect(selection.warnings).toEqual([])
})

it('chooses desktop bundles and installer files per platform', () => {
  expect(desktopSupportForTarget('linux-x64')).toMatchObject({
    supported: true,
    bundles: 'appimage',
  })
  expect(desktopSupportForTarget('darwin-arm64')).toMatchObject({
    supported: true,
    bundles: 'app,dmg',
  })
  expect(desktopSupportForTarget('win32-x64')).toMatchObject({ supported: true, bundles: 'nsis' })
  expect(desktopSupportForTarget('linux-x64-musl').supported).toBe(false)

  expect(
    selectDesktopInstaller(['clara-desktop', 'Clara_0.2.1_amd64.AppImage', 'SHA256SUMS'], 'linux')
  ).toBe('clara-desktop')
  expect(selectDesktopInstaller(['Clara_0.2.1_aarch64.dmg'], 'darwin')).toBe(
    'Clara_0.2.1_aarch64.dmg'
  )
  expect(selectDesktopInstaller(['Clara_0.2.1_x64-setup.exe', 'SHA256SUMS'], 'win32')).toBe(
    'Clara_0.2.1_x64-setup.exe'
  )
  expect(selectDesktopInstaller(['SHA256SUMS'], 'linux')).toBeUndefined()
  expect(selectDesktopInstaller(['clara-desktop'], 'linux-x64-musl')).toBeUndefined()
})

it('selects host or Docker desktop builds and plans the Docker command', () => {
  const hostReady = () => ({ status: 0, stdout: '', stderr: '' })
  expect(
    selectDesktopBuildMode('linux-x64', { platform: 'linux', spawnSyncImpl: hostReady })
  ).toEqual({ mode: 'host' })
  expect(
    selectDesktopBuildMode('darwin-arm64', {
      platform: 'linux',
      spawnSyncImpl: () => ({ status: 1, stdout: '', stderr: 'missing' }),
    })
  ).toEqual({ mode: 'host' })

  const dockerReady = (command, args) => {
    if (command === 'pkg-config') return { status: 1, stdout: '', stderr: 'missing' }
    if (command === 'docker' && args[0] === 'version') return { status: 0, stdout: 'ok' }
    if (command === 'docker' && args[0] === 'buildx') return { status: 0, stdout: 'ok' }
    return { status: 1, stdout: '', stderr: 'unexpected' }
  }
  expect(
    selectDesktopBuildMode('linux-x64', { platform: 'linux', spawnSyncImpl: dockerReady })
  ).toEqual({ mode: 'docker' })
  expect(() =>
    selectDesktopBuildMode('linux-x64', {
      platform: 'linux',
      spawnSyncImpl: () => ({ status: 1, stdout: '', stderr: 'missing' }),
    })
  ).toThrow(/Docker install with buildx/)
  expect(selectDesktopBuildMode('linux-x64-musl')).toBeUndefined()

  const dockerPlan = createTestReleasePlan({
    root: ROOT,
    stageDir: STAGE,
    target: 'linux-x64',
    channels: ['desktop'],
    versions: VERSIONS,
    now: NOW,
    publishedAt: PUBLISHED_AT,
    desktopBuild: { mode: 'docker' },
  })
  expect(dockerPlan.desktop).toMatchObject({ mode: 'docker', platform: 'linux' })
  expect(spawnSteps(dockerPlan).find((step) => step.id === 'desktop-build').args).toEqual([
    join(ROOT, 'apps/desktop/scripts/build-docker.mjs'),
    '--version',
    VERSIONS.desktop,
    '--bundles',
    'appimage',
    '--output',
    join(STAGE, 'desktop'),
  ])
})

it('builds the dev-store command arguments for the local registry interface', () => {
  const paths = {
    inputPath: '/tmp/store-input.json',
    storeDir: join(ROOT, 'dist/dev-registry'),
    baseUrl: 'http://127.0.0.1:8799/v1',
    themesDir: join(ROOT, 'apps/registry/themes/clara'),
  }
  expect(createDevStoreArgs(paths)).toEqual([
    '--filter',
    '@clara/registry-site',
    'exec',
    'tsx',
    'src/cli.ts',
    'dev-store',
    '--input',
    paths.inputPath,
    '--out',
    paths.storeDir,
    '--base-url',
    paths.baseUrl,
    '--themes',
    paths.themesDir,
    '--dev-key',
    '--configure-dev',
  ])
  expect(
    createServeArgs({
      storeDir: paths.storeDir,
      host: '0.0.0.0',
      port: 8799,
      publicUrl: 'http://192.168.1.20:8799/v1',
    })
  ).toEqual([
    '--filter',
    '@clara/registry-site',
    'exec',
    'tsx',
    'src/cli.ts',
    'serve',
    '--dir',
    paths.storeDir,
    '--host',
    '0.0.0.0',
    '--port',
    '8799',
    '--public-url',
    'http://192.168.1.20:8799/v1',
  ])
  expect(devStorePaths(ROOT, { baseUrl: 'http://100.64.0.8:8799/v1/' })).toEqual({
    storeDir: join(ROOT, 'dist/dev-registry'),
    themesDir: join(ROOT, 'apps/registry/themes/clara'),
    baseUrl: 'http://100.64.0.8:8799/v1',
  })
})

it('probes a dev registry with injected fetch and distinguishes serving, occupied, and free', async () => {
  const serving = await probeDevRegistry({
    fetchImpl: async (url) => {
      expect(url).toBe('http://127.0.0.1:8799/v1/index.json')
      return { ok: true, status: 200, text: async () => '{"sections":{}}' }
    },
    expectedIndex: '{"sections":{}}',
  })
  expect(serving.state).toBe('serving')

  const otherRegistry = await probeDevRegistry({
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{"sections":{"core":{}}' }),
    expectedIndex: '{"sections":{}}',
  })
  expect(otherRegistry.state).toBe('occupied')
  expect(otherRegistry.detail).toMatch(/different registry/)

  const occupied = await probeDevRegistry({
    fetchImpl: async () => ({ ok: false, status: 404 }),
  })
  expect(occupied.state).toBe('occupied')
  expect(occupied.detail).toMatch(/HTTP 404/)

  const available = await probeDevRegistry({
    fetchImpl: async () => {
      throw Object.assign(new Error('connect ECONNREFUSED'), {
        cause: { code: 'ECONNREFUSED' },
      })
    },
  })
  expect(available.state).toBe('available')

  const timedOut = await probeDevRegistry({
    fetchImpl: async () => {
      throw Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' })
    },
  })
  expect(timedOut.state).toBe('occupied')

  const wildcard = await probeDevRegistry({
    host: '0.0.0.0',
    port: 9000,
    fetchImpl: async (url) => {
      expect(url).toBe('http://127.0.0.1:9000/v1/index.json')
      return { ok: true, status: 200, text: async () => '{}' }
    },
  })
  expect(wildcard.state).toBe('serving')
})

it('renders a summary with target, versions, store, URL, and dev-source hints', () => {
  const entries = {
    cli: {
      localVersion: '0.1.0',
      liveVersion: '0.2.0',
      version: VERSIONS.cli,
    },
    tui: {
      localVersion: '0.3.0',
      version: VERSIONS.tui,
    },
  }
  const plan = {
    target: 'linux-x64',
    stageDir: STAGE,
    warnings: ['Desktop test releases are not supported on linux-x64-musl; skipping desktop.'],
    channels: ['cli', 'tui'],
  }
  const summary = renderTestReleaseSummary({
    plan,
    entries,
    storeDir: join(ROOT, 'dist/dev-registry'),
    baseUrl: 'http://127.0.0.1:8799/v1',
  })
  expect(summary).toMatch(/Test release target: linux-x64/)
  expect(summary).toContain(VERSIONS.cli)
  expect(summary).toContain(VERSIONS.tui)
  expect(summary).toContain('local 0.1.0, live 0.2.0')
  expect(summary).toContain(join(ROOT, 'dist/dev-registry'))
  expect(summary).toContain('http://127.0.0.1:8799/v1')
  expect(summary).toContain('configured in the shared CLI config')
  expect(summary).toContain('clara update --registry dev')
  expect(summary).toContain('pnpm task registry')
  expect(summary).toContain('Warning: Desktop test releases are not supported')
})

it('prunes older test release stages while keeping the previous and new builds', () => {
  const root = mkdtempSync(join(tmpdir(), 'clara-test-release-stages-'))
  try {
    const stagesDir = join(root, 'dist', 'test-release')
    for (const name of ['900-9', '1000-1', '1100-2', '200-7']) {
      mkdirSync(join(stagesDir, name), { recursive: true })
    }
    writeFileSync(join(stagesDir, 'notes.txt'), 'keep')
    mkdirSync(join(stagesDir, 'not-a-stage'))

    const result = pruneTestReleaseStages(root, { keepDir: join(stagesDir, '1100-2') })

    expect(result.kept).toEqual(['1100-2', '1000-1'])
    expect(result.removed.sort()).toEqual(['200-7', '900-9'])
    expect(result.failed).toEqual([])
    expect(existsSync(join(stagesDir, '1100-2'))).toBe(true)
    expect(existsSync(join(stagesDir, '1000-1'))).toBe(true)
    expect(existsSync(join(stagesDir, '900-9'))).toBe(false)
    expect(existsSync(join(stagesDir, '200-7'))).toBe(false)
    expect(existsSync(join(stagesDir, 'notes.txt'))).toBe(true)
    expect(existsSync(join(stagesDir, 'not-a-stage'))).toBe(true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it('keeps the current stage even when an older stage sorts newer', () => {
  const root = mkdtempSync(join(tmpdir(), 'clara-test-release-current-'))
  try {
    const stagesDir = join(root, 'dist', 'test-release')
    for (const name of ['100-1', '200-2', '300-3']) {
      mkdirSync(join(stagesDir, name), { recursive: true })
    }

    const result = pruneTestReleaseStages(root, { keepDir: join(stagesDir, '100-1') })

    expect(result.kept).toEqual(['300-3', '100-1'])
    expect(result.removed).toEqual(['200-2'])
    expect(existsSync(join(stagesDir, '300-3'))).toBe(true)
    expect(existsSync(join(stagesDir, '100-1'))).toBe(true)
    expect(existsSync(join(stagesDir, '200-2'))).toBe(false)
    expect(pruneTestReleaseStages(join(root, 'missing'))).toEqual({
      kept: [],
      removed: [],
      failed: [],
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
