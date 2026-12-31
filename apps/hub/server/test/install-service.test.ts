import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import { InstallJobService, type InstallRunner } from '@clara/adapter-install'
import type { PanelInstallDockerTargets, PanelInstallSshTargets } from '@clara/shared-types'
import type { ServerConfig } from '../src/config.ts'
import type { RegistryService, ResolvedAdapterInstall } from '../src/registry/registry-service.ts'
import { InstallService } from '../src/panel/install-service.ts'

const SHA = 'a'.repeat(64)
const REGISTRY = 'https://registry.test/v1'

function config(relay = true): ServerConfig {
  return {
    local: { host: '127.0.0.1', bindHost: '127.0.0.1', port: 8788 },
    ...(relay
      ? {
          relay: {
            url: 'wss://relay.example',
            room: 'room',
            agentToken: 'a'.repeat(32),
          },
        }
      : {}),
    pairingBaseUrl: 'https://clara.example',
    configDir: join(tmpdir(), 'clara-install'),
    configPath: join(tmpdir(), 'clara-install', 'server.json'),
    dataDir: join(tmpdir(), 'clara-install'),
    dbPath: join(tmpdir(), 'clara-install', 'clara.db'),
    registriesPath: join(tmpdir(), 'clara-install', 'config.json'),
    registries: [],
    registryCacheDir: join(tmpdir(), 'clara-install', 'cache', 'registry'),
    sources: {
      localHost: 'default',
      localBindHost: 'default',
      localPort: 'default',
      relayUrl: relay ? 'file' : 'none',
      relayRoom: relay ? 'file' : 'none',
      agentToken: relay ? 'file' : 'none',
      pairingBaseUrl: 'default',
    },
  }
}

const manifest = {
  schemaVersion: 1 as const,
  harness: 'opencode',
  version: '0.1.0-dev+abc1234',
  install: `${REGISTRY}/providers/clara/adapters/opencode/0.1.0/install.sh`,
  installSha256: SHA,
  artifacts: {
    'linux-x64': {
      url: `${REGISTRY}/providers/clara/adapters/opencode/0.1.0/linux-x64`,
      sha256: SHA,
    },
  },
}

function registry(overrides: Partial<RegistryService> = {}): RegistryService {
  return {
    adapterCatalog: async () => ({
      provider: 'clara' as const,
      checkedAt: new Date(0).toISOString(),
      sources: [],
      entries: [
        {
          kind: 'opencode',
          ok: true,
          checkedAt: new Date(0).toISOString(),
          registryId: 'official',
          provider: 'clara',
          sourceUrl: REGISTRY,
          priority: 100,
          trusted: true,
          signed: true,
          stale: false,
          manifestUrl: `${REGISTRY}/providers/clara/adapters/opencode/index.json`,
          manifest,
          candidates: [],
          shadowed: [],
          ignored: [],
        },
      ],
    }),
    resolveAdapter: async (kind: string, registryId?: string) => ({
      kind,
      registryId: registryId ?? 'official',
      provider: 'clara',
      sourceUrl: REGISTRY,
      manifestUrl: `${REGISTRY}/providers/clara/adapters/${kind}/index.json`,
      installUrl: manifest.install,
      manifest,
      candidate: {} as never,
    }),
    resolveLatestAdapter: async (kind: string) => ({
      kind,
      registryId: 'dev',
      provider: 'clara',
      sourceUrl: 'https://dev.example/v1',
      manifestUrl: `https://dev.example/v1/providers/clara/adapters/${kind}/index.json`,
      installUrl: manifest.install,
      manifest: { ...manifest, version: '0.2.0' },
      candidate: {} as never,
    }),
    ...overrides,
  } as unknown as RegistryService
}

function service(
  overrides: Partial<ConstructorParameters<typeof InstallService>[0]> = {}
): InstallService {
  return new InstallService({
    config: config(),
    registry: registry(),
    log: () => {},
    ...overrides,
  })
}

type CapturedRun = {
  command: string
  args: string[]
  signal: AbortSignal
  env?: NodeJS.ProcessEnv
}

function runnerFixture(hold = false): { jobs: InstallJobService; runs: CapturedRun[] } {
  const runs: CapturedRun[] = []
  const runner: InstallRunner = (command, args, _onLine, signal, env) => {
    runs.push({ command, args, signal, ...(env ? { env } : {}) })
    if (!hold) return Promise.resolve({ exitCode: 0 })
    return new Promise((resolve) => {
      const abort = () => resolve({ exitCode: null, signal: 'SIGTERM' })
      if (signal.aborted) {
        abort()
        return
      }
      signal.addEventListener('abort', abort, { once: true })
    })
  }
  return { jobs: new InstallJobService({ runner }), runs }
}

async function settle(install: InstallService, id: string) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const job = install.job(id)
    if (job && job.state !== 'running') return job
    await new Promise((resolve) => setTimeout(resolve, 1))
  }
  return install.job(id)
}

describe('install service', () => {
  it('runs a local install with the PATH of the hub user', async () => {
    const { jobs, runs } = runnerFixture()
    const install = service({ jobs, platform: 'linux', toolPath: async () => '/home/me/tools' })
    await install.start({ kind: 'opencode', method: 'local', pairingCode: 'code' })
    expect(runs[0]).toMatchObject({ command: 'sh', env: { PATH: '/home/me/tools' } })
    await install.start({
      kind: 'opencode',
      method: 'docker',
      container: 'box',
      pairingCode: 'code',
    })
    expect(runs[1]?.env).toBeUndefined()
  })

  it('installs through the clara command on Windows, which has no sh', async () => {
    const { jobs, runs } = runnerFixture()
    const install = service({ jobs, platform: 'win32', toolPath: async () => 'C:\\tools' })
    await install.start({ kind: 'opencode', method: 'local', pairingCode: 'code' })
    expect(runs[0]?.command).toMatch(/clara/)
    expect(runs[0]?.args.slice(0, 5)).toEqual(['adapters', 'install', 'opencode', '--pair', 'code'])
    await expect(
      install.start({
        kind: 'opencode',
        method: 'local',
        pairingCode: 'code',
        harnessPath: 'C:\\opencode.exe',
      })
    ).rejects.toMatchObject({ code: 'unsupported_option' })
  })

  it('reports availability and registry entries', async () => {
    const available = await service().info()
    expect(available.enabled).toBe(true)
    expect(available.available).toBe(true)
    expect(available.registry.entries[0]?.ok).toBe(true)
  })

  it('resolves a chosen source manifest and builds the one-line command', async () => {
    const install = service()
    const resolved = await install.manifest('opencode', 'dev')
    expect(resolved.registryId).toBe('dev')
    expect(resolved.manifest.version).toBe(manifest.version)
    expect(install.command(resolved.manifest, 'clara-harness1_code', undefined, REGISTRY)).toBe(
      `curl -fsSL ${manifest.install} | CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}' sh -s -- --pair clara-harness1_code`
    )
    expect(
      install.command(resolved.manifest, 'clara-harness1_code', 'http://127.0.0.1:4096', REGISTRY)
    ).toBe(
      `curl -fsSL ${manifest.install} | CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}' sh -s -- --pair clara-harness1_code '--opencode-url' 'http://127.0.0.1:4096'`
    )
    expect(install.deepLink('clara-harness1_code')).toBe('clara://adapter?code=clara-harness1_code')

    const latest = await install.latestManifest('opencode')
    expect(latest).toMatchObject({
      registryId: 'dev',
      sourceUrl: 'https://dev.example/v1',
      manifest: { version: '0.2.0' },
    })
  })

  it('passes an optional harness path with the flag for that installer', () => {
    const install = service()
    expect(
      install.command(
        { ...manifest, harness: 'pi' },
        'clara-harness1_code',
        undefined,
        REGISTRY,
        '/opt/My Tools/pi'
      )
    ).toBe(
      `curl -fsSL ${manifest.install} | CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}' sh -s -- --pair clara-harness1_code '--pi-path' '/opt/My Tools/pi'`
    )
    expect(
      install.command(
        { ...manifest, harness: 'claude' },
        'clara-harness1_code',
        undefined,
        REGISTRY,
        '/opt/My Tools/claude'
      )
    ).toBe(
      `curl -fsSL ${manifest.install} | CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}' sh -s -- --pair clara-harness1_code '--claude-path' '/opt/My Tools/claude'`
    )
    expect(
      install.command(
        { ...manifest, harness: 'opencode' },
        'clara-harness1_code',
        undefined,
        REGISTRY,
        '/opt/opencode'
      )
    ).toBe(
      `curl -fsSL ${manifest.install} | CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}' sh -s -- --pair clara-harness1_code '--opencode-path' '/opt/opencode'`
    )
  })

  it('reports the installed adapter version and provenance next to the registry version', async () => {
    const info = await service({
      installedAdapter: (kind) =>
        kind === 'opencode'
          ? {
              version: '0.0.9',
              registryId: 'dev',
              provider: 'clara',
              sourceUrl: 'https://dev.test/v1',
            }
          : undefined,
    }).info()
    expect(info.registry.entries[0]?.installedVersion).toBe('0.0.9')
    expect(info.registry.entries[0]?.installedRegistryId).toBe('dev')
    expect(info.registry.entries[0]?.installedSourceUrl).toBe('https://dev.test/v1')
    expect(info.registry.entries[0]?.manifest?.version).toBe(manifest.version)

    const fallback = await service({
      installedAdapter: () => ({ version: '0.0.9' }),
    }).info()
    expect(fallback.registry.entries[0]?.installedRegistryId).toBe('official')
    expect(fallback.registry.entries[0]?.installedProvider).toBe('clara')

    const offline = await service({ installedAdapter: () => undefined }).info()
    expect(offline.registry.entries[0]?.installedVersion).toBeUndefined()
  })

  it('discovers SSH and Docker install targets', async () => {
    const ssh: PanelInstallSshTargets = {
      available: true,
      hosts: [{ alias: 'prod', hostname: 'prod.example', user: 'ubuntu', port: 2222 }],
    }
    const docker: PanelInstallDockerTargets = {
      available: false,
      reason: 'Docker is not available on this machine.',
      containers: [],
    }
    const sshTargets = vi.fn(async () => ssh)
    const dockerTargets = vi.fn(async () => docker)
    const install = service({ sshTargets, dockerTargets })

    await expect(install.targets()).resolves.toEqual({ ssh, docker })
    expect(sshTargets).toHaveBeenCalledOnce()
    expect(dockerTargets).toHaveBeenCalledOnce()
  })

  it('starts a local install job from the resolved manifest', async () => {
    const { jobs, runs } = runnerFixture()
    const install = service({ jobs })
    const started = await install.start({
      kind: 'opencode',
      method: 'local',
      pairingCode: 'clara-harness1_code',
      opencodeUrl: 'http://127.0.0.1:4096',
    })

    expect(started).toMatchObject({
      kind: 'opencode',
      method: 'local',
      target: 'this machine',
      state: 'running',
    })
    expect(started.lines[0]).toBe('Installing opencode on this machine.')
    expect(runs).toHaveLength(1)
    expect(runs[0]?.command).toBe('sh')
    expect(runs[0]?.args[0]).toBe('-c')
    const script = runs[0]?.args[1] ?? ''
    expect(script).toContain(`download '${manifest.install}' "$tmp"`)
    expect(script).toContain(`CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}'`)
    expect(script).toContain("'--pair' 'clara-harness1_code'")
    expect(script).toContain("'--opencode-url' 'http://127.0.0.1:4096'")
    expect((await settle(install, started.id))?.state).toBe('succeeded')
  })

  it('resolves the chosen registry source and records its URL', async () => {
    const DEV = 'http://127.0.0.1:8799/v1'
    const resolutions: Array<[string, string | undefined]> = []
    const { jobs, runs } = runnerFixture()
    const install = service({
      jobs,
      registry: registry({
        resolveAdapter: async (kind, registryId) => {
          resolutions.push([kind, registryId])
          return {
            kind,
            registryId: registryId ?? 'official',
            provider: 'clara',
            sourceUrl: DEV,
            manifestUrl: `${DEV}/providers/clara/adapters/${kind}/index.json`,
            installUrl: `${DEV}/providers/clara/adapters/${kind}/0.2.0/install.sh`,
            manifest: {
              ...manifest,
              version: '0.2.0',
              install: `${DEV}/providers/clara/adapters/${kind}/0.2.0/install.sh`,
            },
            candidate: {} as never,
          } satisfies ResolvedAdapterInstall
        },
      }),
    })

    const started = await install.start({
      kind: 'claude',
      method: 'local',
      pairingCode: 'code',
      registryId: 'dev',
      harnessPath: '/opt/My Tools/claude',
    })

    expect(started.kind).toBe('claude')
    expect(resolutions).toEqual([['claude', 'dev']])
    const script = runs[0]?.args[1] ?? ''
    expect(script).toContain(`download '${DEV}/providers/clara/adapters/claude/0.2.0/install.sh'`)
    expect(script).toContain(`CLARA_ADAPTER_REGISTRY_URL='${DEV}'`)
    expect(script).toContain("'--claude-path' '/opt/My Tools/claude'")
    expect(install.job(started.id)).toBeDefined()
  })

  it('starts SSH and Docker install jobs with target arguments', async () => {
    const sshFixture = runnerFixture()
    const ssh = service({ jobs: sshFixture.jobs })

    const aliasJob = await ssh.start({
      kind: 'opencode',
      method: 'ssh',
      pairingCode: 'code',
      host: { alias: 'build-box' },
    })
    expect(aliasJob.target).toBe('build-box')
    expect(sshFixture.runs[0]?.command).toBe('ssh')
    expect(sshFixture.runs[0]?.args).toEqual([
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-o',
      'ConnectTimeout=10',
      'build-box',
      expect.stringContaining("'--pair' 'code'"),
    ])

    await ssh.start({
      kind: 'opencode',
      method: 'ssh',
      pairingCode: 'code',
      host: { hostname: 'server.example', user: 'ubuntu', port: 2222 },
    })
    expect(sshFixture.runs[1]?.args.slice(0, -1)).toEqual([
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-o',
      'ConnectTimeout=10',
      '-p',
      '2222',
      'ubuntu@server.example',
    ])

    const dockerFixture = runnerFixture()
    const docker = service({ jobs: dockerFixture.jobs })
    const dockerJob = await docker.start({
      kind: 'opencode',
      method: 'docker',
      pairingCode: 'code',
      container: 'clara-adapter-opencode',
    })
    expect(dockerJob.target).toBe('clara-adapter-opencode')
    expect(dockerFixture.runs[0]?.command).toBe('docker')
    expect(dockerFixture.runs[0]?.args.slice(0, 4)).toEqual([
      'exec',
      'clara-adapter-opencode',
      'sh',
      '-lc',
    ])
    expect(dockerFixture.runs[0]?.args[4]).toContain("'--pair' 'code'")
  })

  it('rejects invalid kinds, methods, and targets before starting a job', async () => {
    const { jobs, runs } = runnerFixture()
    const install = service({ jobs })

    await expect(
      install.start({ kind: 'bad kind', method: 'local', pairingCode: 'code' })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_kind' })
    await expect(
      install.start({ kind: 'opencode', method: 'ftp' as never, pairingCode: 'code' })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_method' })
    await expect(
      install.start({ kind: 'opencode', method: 'ssh', pairingCode: 'code' })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_ssh_target' })
    await expect(
      install.start({
        kind: 'opencode',
        method: 'ssh',
        pairingCode: 'code',
        host: { hostname: '-oProxyCommand=sh' },
      })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_ssh_target' })
    await expect(
      install.start({
        kind: 'opencode',
        method: 'docker',
        pairingCode: 'code',
        container: '--help',
      })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_container' })
    await expect(
      install.start({ kind: 'opencode', method: 'docker', pairingCode: 'code' })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_container' })
    await expect(
      install.start({
        kind: 'opencode',
        method: 'local',
        pairingCode: 'code',
        opencodeUrl: 'file:///tmp/opencode',
      })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_opencode_url' })
    await expect(
      install.start({
        kind: 'pi',
        method: 'local',
        pairingCode: 'code',
        harnessPath: '/tmp/pi\nrm -rf /',
      })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_harness_path' })
    expect(runs).toHaveLength(0)
  })

  it('exposes, cancels, and closes running install jobs', async () => {
    const { jobs } = runnerFixture(true)
    const install = service({ jobs })

    const started = await install.start({
      kind: 'opencode',
      method: 'local',
      pairingCode: 'code',
    })
    expect(install.job(started.id)).toMatchObject({ id: started.id, state: 'running' })
    expect(install.job('missing')).toBeUndefined()
    expect(install.cancel('missing')).toBe(false)
    expect(install.cancel(started.id)).toBe(true)
    expect((await settle(install, started.id))?.state).toBe('cancelled')
    expect(install.cancel(started.id)).toBe(false)

    const second = await install.start({
      kind: 'claude',
      method: 'local',
      pairingCode: 'code-2',
    })
    install.close()
    expect((await settle(install, second.id))?.state).toBe('cancelled')
  })
})
